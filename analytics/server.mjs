// Private analytics dashboard for tokenflex.codes. Runs on this computer only and reads
// Cloudflare with your own wrangler login (or CLOUDFLARE_API_TOKEN).
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { linkReport } from "./links.mjs";

const domain = "tokenflex.codes";
const port = Number(process.env.PORT) || 4747;
const api = "https://api.cloudflare.com/client/v4";
const ranges = { "24h": 1, "7d": 7, "30d": 30 };
const run = promisify(execFile);

let login;
async function token() {
  if (process.env.CLOUDFLARE_API_TOKEN) return process.env.CLOUDFLARE_API_TOKEN;
  if (login && Date.now() - login.at < 300_000) return login.token;
  try {
    const { stdout } = await run(
      "npx",
      ["--yes", "wrangler", "auth", "token", "--json"],
      { shell: process.platform === "win32" },
    );
    login = { token: JSON.parse(stdout).token, at: Date.now() };
    return login.token;
  } catch {
    throw Error("Not signed in to Cloudflare. Run: npx wrangler login");
  }
}

async function cf(path, body, retry = true) {
  const res = await fetch(api + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + (await token()),
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
  });
  if ((res.status === 401 || res.status === 403) && retry) {
    login = undefined;
    return cf(path, body, false);
  }
  const json = await res.json();
  const error = json.errors?.[0]?.message;
  if (error) throw Error(error);
  return json;
}

let zone;
async function findZone() {
  if (zone) return zone;
  const { result } = await cf("/zones?name=" + domain);
  if (!result[0]) throw Error(domain + " is not in this Cloudflare account.");
  const { id, account, created_on } = result[0];
  return (zone = { id, account: account.id, created: new Date(created_on) });
}

const graphql = async (query) => (await cf("/graphql", { query })).data.viewer;

async function traffic(id, when) {
  const q = (name, extra, fields, limit = 20) =>
    `${name}: httpRequestsAdaptiveGroups(limit: ${limit}, filter: {${when}${extra}}, orderBy: [count_DESC]) { count avg { sampleInterval } ${fields} }`;
  const by = (field) => `dimensions { ${field} }`;
  const like = (...patterns) =>
    `, OR: [${patterns.map((p) => `{clientRequestPath_like: "${p}"}`).join(",")}]`;
  const { zones } =
    await graphql(`{ viewer { zones(filter: {zoneTag: "${id}"}) {
    ${q("total", "", "sum { edgeResponseBytes }", 1)}
    ${q("status", "", by("edgeResponseStatus"))}
    ${q("cache", "", by("cacheStatus"))}
    ${q("bots", "", by("verifiedBotCategory"))}
    ${q("missing", ", edgeResponseStatus: 404", by("clientRequestPath"), 100)}
    ${q("leaked", ", edgeResponseStatus: 200" + like("%/.env%", "%/.git%", "%/wp-%", "%.php%"), by("clientRequestPath"), 10)}
    ${q("files", ', clientRequestPath_in: ["/connect.mjs", "/tokenflex.tgz"], edgeResponseStatus_in: [200, 304]', by("clientRequestPath clientIP userAgent"), 10000)}
    ${q("images", like("/assets/es-%.js", "/assets/gif-%.js"), by("clientRequestPath clientIP userAgentBrowser"), 10000)}
  } } }`);
  return zones[0];
}

async function visitors(account, when) {
  const host = `requestHost_in: ["${domain}", "www.${domain}"], ${when}`;
  const q = (name, dimension, limit = 10, order = "sum_visits_DESC") =>
    `${name}: rumPageloadEventsAdaptiveGroups(limit: ${limit}, filter: {${host}}, orderBy: [${order}]) { count sum { visits } dimensions { ${dimension} } }`;
  const { accounts } =
    await graphql(`{ viewer { accounts(filter: {accountTag: "${account}"}) {
    total: rumPageloadEventsAdaptiveGroups(limit: 1, filter: {${host}}) { count sum { visits } }
    ${q("hours", "datetimeHour", 5000, "datetimeHour_ASC")}
    ${q("referrers", "refererHost", 100)}
    ${q("countries", "countryName", 250)}
    ${q("devices", "deviceType")}
    ${q("browsers", "userAgentBrowser")}
    ${q("systems", "userAgentOS")}
  } } }`);
  return accounts[0];
}

// Percentiles cannot be added up, so speed is one query over the whole range.
async function vitalsFor(account, when) {
  const { accounts } =
    await graphql(`{ viewer { accounts(filter: {accountTag: "${account}"}) {
    vitals: rumWebVitalsEventsAdaptiveGroups(limit: 1, filter: {requestHost_in: ["${domain}", "www.${domain}"], ${when}}) { count quantiles { largestContentfulPaintP75 interactionToNextPaintP75 cumulativeLayoutShiftP75 } }
  } } }`);
  return accounts[0].vitals[0];
}

// Exact counts from the site's own counter. Null until the counter has been deployed.
async function counter(account, since) {
  const base = `/accounts/${account}/d1/database`;
  const { result } = await cf(base + "?name=tokenflex");
  const db = result.find((d) => d.name === "tokenflex");
  if (!db) return { events: null, links: [] };
  const query = async (sql) => {
    try {
      const answer = await cf(`${base}/${db.uuid}/query`, {
        sql,
        params: [since],
      });
      return answer.result[0].results;
    } catch (e) {
      if (/no such table/.test(e.message)) return []; // Nothing counted yet.
      throw e;
    }
  };
  const [events, links] = await Promise.all([
    query(
      "SELECT strftime('%Y-%m-%dT%H:00:00Z', at) AS hour, kind, size, COUNT(*) AS images, SUM(first) AS people FROM exports WHERE at >= datetime(?) GROUP BY hour, kind, size",
    ),
    query(linkReport),
  ]);
  return { events, links };
}

// Cloudflare samples wide queries so coarsely that small counts come out wrong, so ask for
// one UTC day at a time and add the days up. Finished days never change and are kept.
function days(since, until) {
  const out = [];
  for (let from = since; from < until;) {
    const next = new Date(Math.floor(from / 864e5 + 1) * 864e5);
    out.push([from, next < until ? next : until]);
    from = next;
  }
  return out;
}

const finished = new Map();
async function day(id, account, [from, to]) {
  const when = `datetime_geq: "${from.toISOString()}", datetime_lt: "${to.toISOString()}"`;
  if (finished.has(when)) return finished.get(when);
  const both = await Promise.all([traffic(id, when), visitors(account, when)]);
  if (Date.now() - to > 3_600_000) finished.set(when, both);
  return both;
}

function merge(results) {
  const out = {};
  for (const name of Object.keys(results[0])) {
    const rows = new Map();
    for (const row of results.flatMap((r) => r[name])) {
      const key = JSON.stringify(row.dimensions ?? {});
      const seen = rows.get(key);
      if (!seen) {
        rows.set(key, structuredClone(row));
        continue;
      }
      seen.count += row.count;
      for (const field in row.sum) seen.sum[field] += row.sum[field];
      if (row.avg)
        seen.avg.sampleInterval = Math.max(
          seen.avg.sampleInterval,
          row.avg.sampleInterval,
        );
    }
    out[name] = [...rows.values()].sort(
      (a, b) => (b.sum?.visits ?? b.count) - (a.sum?.visits ?? a.count),
    );
  }
  return out;
}

const robot = /bot|crawl|spider|preview|whatsapp|facebookexternal|headless/i;
const unique = (rows) => new Set(rows.map((r) => r.dimensions.clientIP)).size;

// IP addresses are only used here to count devices. They never reach the page.
function summarize(t, v, vitals, events) {
  const file = (path, agent) =>
    unique(
      t.files.filter(
        (r) =>
          r.dimensions.clientRequestPath === path &&
          agent(r.dimensions.userAgent),
      ),
    );
  const chunk = (name) =>
    unique(
      t.images.filter(
        (r) =>
          r.dimensions.clientRequestPath.startsWith("/assets/" + name) &&
          !/curl|bot/i.test(r.dimensions.userAgentBrowser),
      ),
    );
  const list = (rows, key) =>
    rows.map((r) => [r.dimensions[key], r.sum ? r.sum.visits : r.count]);
  return {
    visits: v.total[0]?.sum.visits ?? 0,
    pageViews: v.total[0]?.count ?? 0,
    hours: v.hours.map((r) => [r.dimensions.datetimeHour, r.sum.visits]),
    referrers: list(v.referrers, "refererHost"),
    countries: list(v.countries, "countryName"),
    devices: list(v.devices, "deviceType"),
    browsers: list(v.browsers, "userAgentBrowser"),
    systems: list(v.systems, "userAgentOS"),
    speed: vitals && {
      samples: vitals.count,
      lcp: vitals.quantiles.largestContentfulPaintP75 / 1e6,
      inp: vitals.quantiles.interactionToNextPaintP75 / 1000,
      cls: vitals.quantiles.cumulativeLayoutShiftP75,
    },
    commandRuns: file("/connect.mjs", (a) => /^curl\/|powershell/i.test(a)),
    agentDownloads: file("/tokenflex.tgz", (a) => !robot.test(a)),
    imageMaker: chunk("es-"),
    gifMaker: chunk("gif-"),
    events,
    requests: t.total[0]?.count ?? 0,
    bytes: t.total[0]?.sum.edgeResponseBytes ?? 0,
    status: list(t.status, "edgeResponseStatus"),
    cache: list(t.cache, "cacheStatus"),
    bots: list(t.bots, "verifiedBotCategory").filter(([name]) => name),
    missing: list(t.missing.slice(0, 10), "clientRequestPath"),
    leaked: list(t.leaked, "clientRequestPath"),
    sampled: Object.values(t).some((rows) =>
      rows.some((r) => r.avg.sampleInterval > 1),
    ),
  };
}

async function report(range) {
  const until = new Date();
  const { id, account, created } = await findZone();
  // Nothing exists before the domain was added. A minute inside the 30 day limit.
  const since = new Date(
    Math.max(until - ranges[range] * 864e5 + 60_000, created),
  );
  const parts = [];
  const wanted = days(since, until);
  for (let i = 0; i < wanted.length; i += 4)
    parts.push(
      ...(await Promise.all(
        wanted.slice(i, i + 4).map((d) => day(id, account, d)),
      )),
    );
  const [vitals, counted] = await Promise.all([
    vitalsFor(
      account,
      `datetime_geq: "${since.toISOString()}", datetime_leq: "${until.toISOString()}"`,
    ),
    counter(account, since.toISOString()),
  ]);
  const t = merge(parts.map((p) => p[0]));
  const v = merge(parts.map((p) => p[1]));
  v.hours.sort((a, b) =>
    a.dimensions.datetimeHour.localeCompare(b.dimensions.datetimeHour),
  );
  return {
    range,
    at: until.toISOString(),
    ...summarize(t, v, vitals, counted.events),
    links: counted.links,
  };
}

createServer(async (req, res) => {
  const send = (status, type, body) => {
    res.writeHead(status, {
      "Content-Type": type,
      "Cache-Control": "no-store",
    });
    res.end(body);
  };
  // Refuse other host names, so no website can read this through DNS rebinding.
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host))
    return send(403, "text/plain", "Forbidden");
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname === "/")
      return send(
        200,
        "text/html; charset=utf-8",
        await readFile(new URL("page.html", import.meta.url)),
      );
    const range = url.searchParams.get("range");
    if (url.pathname === "/data" && Object.hasOwn(ranges, range))
      return send(200, "application/json", JSON.stringify(await report(range)));
    send(404, "text/plain", "Not found");
  } catch (e) {
    console.error(e.message);
    send(500, "application/json", JSON.stringify({ error: e.message }));
  }
}).listen(port, "127.0.0.1", () =>
  console.log(`Analytics dashboard: http://127.0.0.1:${port}`),
);
