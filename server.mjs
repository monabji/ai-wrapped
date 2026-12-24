import { cachedClaudeDays } from "./claude-stats.js";
import { codexAccountDays, missingCodexDays } from "./codex-account.mjs";
import { sources, wrappedYear } from "./stats.js";
// Usage API middleware. Never logs keys, prompts or upstream bodies.
import { geminiUsage } from "./gemini.js";
import { grokUsage } from "./grok.js";
import { accountUsage, savedLogins } from "./grok-build.mjs";
import { mistralUsage } from "./mistral.js";
import { homeRoots, logFiles, parseAll, readEntries } from "./logs.mjs";
import { t3Folders, t3History, t3Prompts } from "./t3-code.mjs";
import { openclawCodexHomes, settingsDirs, tools } from "./tools.mjs";
import { readdir, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join, sep } from "node:path";

const DAY = 86_400_000;
const MAX_BODY = 16_384;
const MAX_PAGES = 500;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- rows ----------

const num = (value) => (Number.isFinite(value) && value > 0 ? value : 0);
const utcDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const localDate = (ms) => {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function rowSet(year) {
  const rows = new Map();
  return {
    add(date, model, tokens, requests, localTime, estimated) {
      if (!date.startsWith(`${year}-`) || (!tokens && !requests)) return;
      model = String(model || "unknown");
      const key = `${date}\0${model}`;
      const row = rows.get(key) ?? { date, tokens: 0, requests: 0, model };
      row.tokens += tokens;
      row.requests += requests;
      if (localTime !== undefined) {
        row.timeBands ??= [0, 0, 0, 0];
        row.timeBands[Math.floor(new Date(localTime).getHours() / 6)] += tokens;
      }
      if (estimated) row.estimated = true;
      rows.set(key, row);
    },
    list: () =>
      [...rows.values()].sort((a, b) =>
        a.date + a.model < b.date + b.model ? -1 : 1,
      ),
  };
}

// ---------- official admin APIs ----------

// UTC [start, end) of the year, stopping at the end of today.
const yearRange = (year) => [
  Date.UTC(year, 0, 1),
  Math.min(Date.UTC(year + 1, 0, 1), Math.floor(Date.now() / DAY) * DAY + DAY),
];

function* windows([start, end], days) {
  for (let from = start; from < end; from += days * DAY) {
    yield [from, Math.min(from + days * DAY, end)];
  }
}

const delay = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

async function request(url, { signal, body, ...init }) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        ...init,
        ...(body && { method: "POST", body: JSON.stringify(body) }),
        headers: {
          ...init.headers,
          ...(body && { "content-type": "application/json" }),
        },
        redirect: "error", // never forward a key to another host
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      });
      if (response.ok) return await response.json();
    } catch {
      throw new HttpError(
        502,
        "Could not get a valid response from the provider.",
      );
    }
    await response.body?.cancel().catch(() => {});
    const { status } = response;
    if ((status === 429 || status >= 500) && attempt < 2) {
      const after = Number(response.headers.get("retry-after"));
      await delay(
        Math.min(after > 0 ? after * 1000 : 1000 * 2 ** attempt, 15_000),
        signal,
      );
      continue;
    }
    if (status === 401 || status === 403) {
      throw new HttpError(
        401,
        "The provider rejected this key. Use an admin key with usage read access.",
      );
    }
    if (status === 429)
      throw new HttpError(
        429,
        "The provider is rate limiting requests. Try again later.",
      );
    const error = new HttpError(502, `The provider returned HTTP ${status}.`);
    error.upstream = status;
    throw error;
  }
}

async function* cursorPages(url, options) {
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await request(url, options);
    yield page;
    if (!page.has_more || !page.next_page) return;
    url.searchParams.set("page", page.next_page);
  }
  throw new HttpError(502, "Too much usage data to load in one request.");
}

// developers.openai.com: GET /v1/organization/usage/completions
async function openai({ year, key, signal, rows }) {
  const [start, end] = yearRange(year);
  const url = new URL(
    "https://api.openai.com/v1/organization/usage/completions",
  );
  url.search = new URLSearchParams({
    start_time: start / 1000,
    end_time: end / 1000,
    bucket_width: "1d",
    limit: 31,
    "group_by[]": "model",
  });
  for await (const page of cursorPages(url, {
    headers: { authorization: `Bearer ${key}` },
    signal,
  })) {
    for (const bucket of page.data ?? []) {
      for (const r of bucket.results ?? []) {
        // input_tokens already includes cached and cache-write tokens.
        rows.add(
          utcDate(bucket.start_time * 1000),
          r.model,
          num(r.input_tokens) + num(r.output_tokens),
          num(r.num_model_requests),
        );
      }
    }
  }
}

const anthropicTokens = (u) =>
  num(u.uncached_input_tokens) +
  num(u.cache_read_input_tokens) +
  num(u.output_tokens) +
  num(u.cache_creation?.ephemeral_1h_input_tokens) +
  num(u.cache_creation?.ephemeral_5m_input_tokens);

// platform.claude.com: GET /v1/organizations/analytics/usage (beta, data from 2026-01-01),
// with the legacy usage_report endpoint, which has no request counts, for anything it cannot serve.
async function anthropic({ year, key, signal, rows }) {
  const headers = { "x-api-key": key, "anthropic-version": "2026-10-21" };
  const range = yearRange(year);
  const oldest = yearRange(new Date().getUTCFullYear())[1] - 456 * DAY;
  if (range[0] >= Math.max(Date.UTC(2026, 0, 1), oldest)) {
    const pending = [];
    try {
      for (const [from, to] of windows(range, 31)) {
        const url = new URL(
          "https://api.anthropic.com/v1/organizations/analytics/usage",
        );
        url.search = new URLSearchParams({
          starting_at: new Date(from).toISOString(),
          ending_at: new Date(to).toISOString(),
          time_bucket_width: "1d",
          order_by: "time",
          "group_by[]": "model",
          limit: 1000,
        });
        const options = {
          headers: {
            ...headers,
            "anthropic-beta": "analytics-usage-cost-2026-08-24",
          },
          signal,
        };
        for await (const page of cursorPages(url, options)) {
          for (const r of page.data ?? []) {
            pending.push([
              r.starting_at.slice(0, 10),
              r.group?.model,
              anthropicTokens(r.usage ?? {}),
              num(r.usage?.requests),
            ]);
          }
        }
      }
      for (const row of pending) rows.add(...row);
      return;
    } catch (error) {
      if (error.upstream !== 400 && error.upstream !== 404) throw error;
    }
  }
  const url = new URL(
    "https://api.anthropic.com/v1/organizations/usage_report/messages",
  );
  url.search = new URLSearchParams({
    starting_at: new Date(range[0]).toISOString(),
    ending_at: new Date(range[1]).toISOString(),
    bucket_width: "1d",
    "group_by[]": "model",
    limit: 31,
  });
  for await (const page of cursorPages(url, { headers, signal })) {
    for (const bucket of page.data ?? []) {
      for (const r of bucket.results ?? [])
        rows.add(
          bucket.starting_at.slice(0, 10),
          r.model,
          anthropicTokens(r),
          0,
        );
    }
  }
}

// Cursor Admin API: POST /teams/filtered-usage-events (30-day windows, inclusive bounds)
async function cursor({ year, key, signal, rows }) {
  const headers = {
    authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
  };
  let pages = 0;
  for (const [from, to] of windows(yearRange(year), 30)) {
    for (let page = 1; ; page++) {
      if (++pages > MAX_PAGES)
        throw new HttpError(502, "Too much usage data to load in one request.");
      const data = await request(
        "https://api.cursor.com/teams/filtered-usage-events",
        {
          headers,
          signal,
          body: { startDate: from, endDate: to - 1, page, pageSize: 1000 },
        },
      );
      for (const event of data.usageEvents ?? []) {
        const t = event.tokenUsage ?? {};
        rows.add(
          utcDate(Number(event.timestamp)),
          event.model,
          num(t.inputTokens) +
            num(t.outputTokens) +
            num(t.cacheReadTokens) +
            num(t.cacheWriteTokens),
          1,
        );
      }
      if (!data.pagination?.hasNextPage) break;
    }
  }
}

// xAI Management API: POST /v1/billing/teams/{team_id}/usage
async function xai({ year, key, signal, rows }) {
  const base = "https://management-api.x.ai";
  const headers = { authorization: `Bearer ${key}` };
  const info = await request(`${base}/auth/management-keys/validation`, {
    headers,
    signal,
  });
  const team =
    info.scope === "SCOPE_TEAM" ? info.scopeId || info.teamId : info.teamId;
  if (!team)
    throw new HttpError(
      400,
      "Use an xAI management key that belongs to a team.",
    );
  const stamp = (ms) =>
    new Date(ms).toISOString().slice(0, 19).replace("T", " ");

  async function load(from, to, name, groupBy, add) {
    const data = await request(
      `${base}/v1/billing/teams/${encodeURIComponent(team)}/usage`,
      {
        headers,
        signal,
        body: {
          analyticsRequest: {
            timeRange: {
              startTime: stamp(from),
              endTime: stamp(to),
              timezone: "Etc/GMT",
            },
            timeUnit: "TIME_UNIT_DAY",
            values: [{ name, aggregation: "AGGREGATION_SUM" }],
            groupBy,
            filters: [],
          },
        },
      },
    );
    if (data.limitReached) {
      const days = (to - from) / DAY;
      if (days <= 1)
        throw new HttpError(502, "xAI returned incomplete usage data.");
      const middle = from + Math.floor(days / 2) * DAY;
      await load(from, middle, name, groupBy, add);
      return load(middle, to, name, groupBy, add);
    }
    for (const series of data.timeSeries ?? []) {
      for (const point of series.dataPoints ?? [])
        add(
          series.group ?? [],
          point.timestamp.slice(0, 10),
          num(point.values?.[0]),
        );
    }
  }
  const model = (description) =>
    String(description ?? "").replace(/^Chat /, "");
  const range = yearRange(year);
  await load(
    ...range,
    "units",
    ["unit_type", "description"],
    ([unit, description], date, value) => {
      if (/token/i.test(unit)) rows.add(date, model(description), value, 0);
    },
  );
  await load(
    ...range,
    "transactions",
    ["description"],
    ([description], date, value) =>
      rows.add(date, model(description), 0, value),
  );
}

// ---------- local logs ----------

async function parseCodex(path) {
  const session = { id: path, path, parent: null, events: [] };
  let seenMeta = false;
  let model;
  let previous = "";
  let previousTotal = 0;
  let recorded;
  const sum = (u) => num(u?.input_tokens) + num(u?.output_tokens); // cached and reasoning are subsets
  const counts = (u) => `${u?.input_tokens}:${u?.output_tokens}`;
  const add = (event, timestamp) =>
    event.tokens &&
    session.events.push({ time: Date.parse(timestamp), model, ...event });
  await readEntries(
    path,
    [
      '"token_count"',
      '"token_usage_record"',
      '"turn_context"',
      '"session_meta"',
    ],
    ({ type, timestamp, payload }) => {
      if (type === "session_meta" && !seenMeta) {
        // later ones are copied from the forked parent
        seenMeta = true;
        session.id = payload?.id ?? path;
        session.parent = payload?.forked_from_id ?? null;
      } else if (type === "turn_context") {
        model = payload?.model ?? model;
      } else if (type === "token_usage_record" && payload?.usage) {
        // Newer versions write this before the token_count of the same response.
        recorded = counts(payload.usage);
        const response = payload.response_id;
        add({ key: response, response, tokens: sum(payload.usage) }, timestamp);
      } else if (
        type === "event_msg" &&
        payload?.type === "token_count" &&
        payload.info
      ) {
        const { total_token_usage: total, last_token_usage: last } =
          payload.info;
        const key = JSON.stringify([
          total?.input_tokens,
          total?.cached_input_tokens,
          total?.output_tokens,
          last?.input_tokens,
          last?.output_tokens,
        ]);
        if (key === previous) return; // repeated when only rate limits change
        const tokens = last ? sum(last) : num(sum(total) - previousTotal);
        previous = key;
        previousTotal = sum(total);
        const known = last && counts(last) === recorded;
        recorded = undefined;
        if (!known) add({ key, tokens }, timestamp);
      }
    },
  );
  return session;
}

// Every account's home: the default, the tool's own override, siblings such as ~/.codex-work,
// the ones set in T3 Code and any listed in `extra`. Overlapping copies are safe: logs are
// de-duplicated by id.
async function accountHomes(name, override, extra, fromT3 = []) {
  const sibling = new RegExp(`^\\.${name}[-_].+`);
  const homes = [override];
  for (const root of await homeRoots()) {
    homes.push(join(root, `.${name}`));
    for (const entry of (await readdir(root).catch(() => [])).sort())
      if (sibling.test(entry)) homes.push(join(root, entry));
  }
  homes.push(...fromT3, ...(extra?.split(delimiter) ?? []));
  return [...new Set(homes.filter(Boolean))];
}

async function codexLocal({ rows, notes }) {
  const roots = await homeRoots();
  const t3 = await t3Folders(roots);
  const homes = await accountHomes(
    "codex",
    process.env.CODEX_HOME,
    process.env.TOKENFLEX_CODEX_HOMES,
    [...t3.codex, ...(await openclawCodexHomes(roots))],
  );
  const asking = codexAccountDays(homes, t3.programs);
  const files = await logFiles(
    homes.flatMap((home) => [
      join(home, "sessions"),
      join(home, "archived_sessions"),
    ]),
    /^rollout-.*\.jsonl(\.zst)?$/,
  );
  const sessions = new Map();
  for (const session of await parseAll(files, parseCodex)) {
    // The same session can exist both plain and compressed or archived.
    if (!(sessions.get(session.id)?.events.length >= session.events.length))
      sessions.set(session.id, session);
  }
  // T3 Code logs side requests of a chat itself, under the id of that chat.
  const samples = await logFiles(t3.samples, /\.jsonl$/);
  for (const session of await parseAll(samples, parseCodex))
    sessions.set(session.path, session);
  for (const [path, records] of await t3History(roots, "codex")) {
    const id = path.match(/([\da-f-]{36})\.jsonl(\.zst)?$/)?.[1] ?? path;
    if (sessions.has(id)) continue; // only logs that are gone
    const events = records.map(({ time, model, tokens, key }) => {
      let response;
      try {
        response = JSON.parse(key)[2];
      } catch {
        // Older logs have no response ids.
      }
      return { time, model, tokens, response, key: response };
    });
    sessions.set(id, { id, parent: null, events });
  }
  const prompts = promptCounter();
  for (const prompt of await t3Prompts(roots, "codex")) prompts.add(...prompt);
  const { days: account, unanswered } = await asking;
  if (unanswered)
    notes.push(
      "Codex did not return your account's totals, so only logs on this computer were counted.\nIf you use a ChatGPT plan, sign in to Codex and run this again to add deleted logs and other computers.",
    );
  if (!sessions.size && !account.size && !prompts.days.size)
    throw new HttpError(404, "No Codex logs were found on this computer.");
  const seen = new Set();
  const known = new Set();
  const utc = new Map(); // the account counts in UTC days
  let model;
  for (const { parent, events } of sessions.values()) {
    const inherited = sessions.get(parent)?.events ?? [];
    let skip = 0; // a fork replays its parent's history first
    while (skip < events.length && events[skip].key === inherited[skip]?.key)
      skip++;
    for (const e of events.slice(skip)) {
      if (!e.time || (e.response && seen.has(e.response))) continue;
      seen.add(e.response);
      const date = localDate(e.time);
      const day = utcDate(e.time);
      rows.add(date, e.model, e.tokens, 1, e.time);
      known.add(date);
      utc.set(day, (utc.get(day) ?? 0) + e.tokens);
      model = e.model ?? model;
    }
  }
  for (const [date, tokens] of missingCodexDays(utc, account)) {
    rows.add(date, "unknown", tokens, 0);
    known.add(date);
  }
  addPromptDays(rows, known, prompts.days, model);
}

async function parseClaude(path) {
  const messages = new Map();
  await readEntries(
    path,
    ['"usage"'],
    ({ type, timestamp, requestId, uuid, message }) => {
      if (
        type !== "assistant" ||
        !message?.usage ||
        message.model === "<synthetic>"
      )
        return;
      const u = message.usage;
      const tokens =
        num(u.input_tokens) +
        num(u.output_tokens) +
        num(u.cache_creation_input_tokens) +
        num(u.cache_read_input_tokens);
      const time = Date.parse(timestamp);
      if (!tokens || !time) return;
      const key = message.id ? `${message.id}:${requestId ?? ""}` : uuid;
      keepLargest(messages, key, { time, model: message.model, tokens });
    },
  );
  return messages;
}

// One response is logged once per content block, and again in resumed sessions.
function keepLargest(map, key, value) {
  const old = map.get(key);
  map.set(
    key,
    old
      ? {
          ...old,
          time: Math.min(old.time, value.time),
          tokens: Math.max(old.tokens, value.tokens),
        }
      : value,
  );
}

// The Claude desktop app keeps its own list of coding sessions, and a separate Claude folder for
// every Cowork session.
async function claudeDesktop(roots) {
  const apps = [];
  for (const root of roots) {
    apps.push(
      join(root, "Library", "Application Support", "Claude"),
      join(root, ".config", "Claude"),
      join(root, "AppData", "Roaming", "Claude"),
    );
    const packages = join(root, "AppData", "Local", "Packages");
    for (const name of await readdir(packages).catch(() => []))
      if (name.startsWith("Claude_"))
        apps.push(join(packages, name, "LocalCache", "Roaming", "Claude"));
  }
  const homes = [];
  async function find(dir, depth) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === ".claude") homes.push(join(dir, entry.name));
      else if (depth && !/^(outputs|uploads|skills-plugin)$/.test(entry.name))
        await find(join(dir, entry.name), depth - 1);
    }
  }
  for (const app of apps) await find(join(app, "local-agent-mode-sessions"), 4);
  const sessions = await logFiles(
    apps.map((app) => join(app, "claude-code-sessions")),
    /^local_.*\.json$/,
  );
  return { homes, sessions };
}

async function claudeLocal({ rows }) {
  const homes = await homeRoots();
  const desktop = await claudeDesktop(homes);
  const roots = [
    ...(await accountHomes(
      "claude",
      process.env.CLAUDE_CONFIG_DIR,
      process.env.TOKENFLEX_CLAUDE_HOMES,
      (await t3Folders(homes)).claude,
    )),
    join(homedir(), ".config", "claude"),
    ...desktop.homes,
  ];
  const all = new Map();
  const cached = new Map(); // copied account folders hold the same days
  const prompts = promptCounter();
  const activity = new Set();
  // Claude Code deletes logs after 30 days. T3 Code still knows the ones it has read.
  const history = await t3History(homes, "claude");
  const recall = (into, records) => {
    for (const { time, model, tokens, key } of records)
      if (model !== "<synthetic>")
        keepLargest(into, key ?? `${time}:${model}`, { time, model, tokens });
  };
  for (const root of new Set(roots)) {
    const files = await logFiles([join(root, "projects")], /\.jsonl$/);
    const own = new Map();
    for (const found of await parseAll(files, parseClaude))
      for (const [key, value] of found) keepLargest(own, key, value);
    const base = (await realpath(root).catch(() => root)) + sep;
    for (const [path, records] of history)
      if (path.startsWith(base)) {
        recall(own, records);
        history.delete(path);
      }
    const known = new Map();
    for (const [key, m] of own) {
      const date = localDate(m.time);
      known.set(date, (known.get(date) ?? 0) + m.tokens);
      keepLargest(all, key, m);
    }
    // Only the time and session id are used. Prompts never leave this file.
    await readEntries(
      join(root, "history.jsonl"),
      ['"timestamp"'],
      ({ timestamp, sessionId }) => prompts.add(timestamp, sessionId),
    );
    let stats;
    try {
      stats = JSON.parse(
        await readFile(join(root, "stats-cache.json"), "utf8"),
      );
    } catch {
      continue; // missing or unreadable
    }
    for (const day of Array.isArray(stats?.dailyActivity)
      ? stats.dailyActivity
      : [])
      if (/^\d{4}-\d{2}-\d{2}$/.test(day?.date) && day.messageCount > 0)
        activity.add(day.date);
    for (const row of cachedClaudeDays(stats, known))
      cached.set([row.date, row.model, row.tokens].join(), row);
  }
  for (const records of history.values()) recall(all, records);
  for (const prompt of await t3Prompts(homes, "claudeAgent"))
    prompts.add(...prompt);
  for (const path of desktop.sessions)
    try {
      const session = JSON.parse(await readFile(path, "utf8"));
      prompts.add(session.createdAt, path);
      prompts.add(session.lastActivityAt, path);
    } catch {
      // being written
    }
  if (!all.size && !cached.size && !prompts.days.size && !activity.size)
    throw new HttpError(
      404,
      "No Claude Code logs were found on this computer.",
    );
  const known = new Set();
  let model;
  for (const m of all.values()) {
    rows.add(localDate(m.time), m.model, m.tokens, 1, m.time);
    known.add(localDate(m.time));
    model = m.model;
  }
  for (const row of cached.values()) {
    rows.add(row.date, row.model, row.tokens, 0, undefined, true);
    known.add(row.date);
    model ??= row.model;
  }
  for (const date of activity)
    if (!prompts.days.has(date)) prompts.days.set(date, 1);
  addPromptDays(rows, known, prompts.days, model);
}

// Prompts per day from a tool's prompt history. Copied account folders repeat entries.
function promptCounter() {
  const seen = new Set();
  const days = new Map();
  return {
    days,
    add(time, session) {
      const key = `${time}:${session}`;
      if (!Number.isFinite(time) || time <= 0 || seen.has(key)) return;
      seen.add(key);
      const date = localDate(time);
      days.set(date, (days.get(date) ?? 0) + 1);
    },
  };
}
// Days whose logs were deleted but whose prompts are still listed. Each prompt was at least
// one request. Their tokens are gone, and guessing from prompts was up to nine times off.
// The row borrows a model name already in use, so it adds nothing to the model ranking.
function addPromptDays(rows, known, prompts, model) {
  for (const [date, n] of prompts)
    if (!known.has(date)) rows.add(date, model, 0, n);
}

// The tools that only differ in where their files are and how one is read.
async function toolLocal(id, { rows, notes }) {
  const tool = tools[id];
  const roots = await homeRoots();
  const t3 = await t3Folders(roots);
  const files = await tool.files({
    roots: [...roots, ...t3.homes],
    env: (name) =>
      [process.env, ...t3.env].map((env) => env[name]).filter(Boolean),
    antigravity: t3.antigravity,
    notes,
  });
  if (!files.length)
    throw new HttpError(
      404,
      `No ${sources[id][0]} usage was found on this computer.`,
    );
  let failure;
  const found = await parseAll(files, (path) =>
    tool.read(path).catch((error) => {
      failure = error;
    }),
  );
  const turns = new Map();
  for (const usage of (tool.choose?.(found) ?? found).flat())
    if (usage.tokens && usage.time)
      keepLargest(turns, usage.id, { requests: 1, ...usage });
  if (failure && !turns.size)
    throw failure.syscall?.startsWith("spawn")
      ? new HttpError(500, "needs Node 22.13 or newer to be read")
      : failure;
  if (failure) notes.push(`Some ${sources[id][0]} files could not be read.`);
  addTurns(rows, turns.values());
}

async function grokLocal({ rows }) {
  const roots = await homeRoots();
  const homes = await accountHomes(
    "grok",
    process.env.GROK_HOME,
    undefined,
    (await t3Folders(roots)).grok,
  );
  const files = await logFiles(
    homes.map((home) => join(home, "sessions")),
    /^updates\.jsonl$/,
  );
  const seen = new Map();
  for (const turns of await parseAll(files, async (path) => {
    const turns = [];
    await readEntries(path, ['"turn_completed"'], (entry) =>
      turns.push(...grokUsage(entry)),
    );
    return turns;
  }))
    for (const turn of turns) seen.set(turn.id, turn);
  for (const records of (await t3History(roots, "grok")).values())
    for (const { key, session, time, model, tokens } of records) {
      const id = key?.slice(session.length + 1) ?? `:${time}:${model}`;
      if (!seen.has(id)) seen.set(id, { time, model, tokens, requests: 1 });
    }
  addTurns(rows, seen.values(), await t3Prompts(roots, "grok"));
}

async function grokBuildLocal({ year, rows, notes }) {
  const roots = await homeRoots();
  const env = (name) => [process.env[name]].filter(Boolean);
  const { logins, problem, failure } = await savedLogins(
    settingsDirs({ roots, env }),
    roots,
    [...env("GROK_HOME"), ...roots.map((root) => join(root, ".grok"))],
  );
  const file =
    "You can import the usage file from https://cursor.com/dashboard/usage, but since October it can lack Grok Bot and newer plans";
  if (problem === "encrypted")
    throw new HttpError(403, "encrypts its login, so it was not read. " + file);
  if (problem === "unreadable")
    throw failure.syscall?.startsWith("spawn")
      ? new HttpError(500, "needs Node 22.13 or newer to be read")
      : failure;
  if (problem === "expired")
    throw new HttpError(
      401,
      "has an old login. Open the app, then run this again",
    );
  if (!logins.length)
    throw new HttpError(404, "Grok Build is not signed in on this computer.");
  const accounts = await Promise.all(
    logins.map((login) => accountUsage(login, ...yearRange(year))),
  );
  const events = accounts.flatMap((account) => account.events);
  const failed = accounts.map((account) => account.failure).filter(Boolean);
  if (failed.length && !events.length)
    throw failed.every((error) => error.rejected)
      ? new HttpError(401, "did not accept its saved login. " + file)
      : new HttpError(
          502,
          "could not be loaded from cursor.com. Try again later",
        );
  if (failed.length)
    notes.push(
      "Some Grok Build or Grok Bot usage may be missing, because cursor.com did not answer every request. Run this again later to add it.",
    );
  else if (accounts.some((account) => account.uncounted))
    notes.push(
      "cursor.com gave no token counts for some Grok Bot usage. Those days count as active, but their tokens are missing.",
    );
  // In UTC days, like the file from the dashboard.
  for (const { time, model, tokens } of events)
    rows.add(utcDate(time), model, tokens, 1, time);
}

async function mistralLocal({ rows }) {
  const roots = await homeRoots();
  const homes = await accountHomes(
    "vibe",
    process.env.VIBE_HOME,
    undefined,
    (await t3Folders(roots)).vibe,
  );
  const folders = [];
  for (const home of homes) {
    folders.push(join(home, "logs", "session"));
    // The folder can be changed in the settings.
    const config = await readFile(join(home, "config.toml"), "utf8").catch(
      () => "",
    );
    const moved = config.match(/^\s*save_dir\s*=\s*["'](.+)["']/m)?.[1];
    if (moved) folders.push(moved.replace(/^~/, homedir()));
  }
  const files = await logFiles(folders, /^(meta|session_.*)\.json$/);
  const sessions = await parseAll(files, async (path) => {
    try {
      // The rest of these files is prompts and settings.
      const file = JSON.parse(await readFile(path, "utf8"));
      const meta = file.metadata ?? file;
      const config = meta.config ?? meta.agent_config;
      return {
        session_id: meta.session_id,
        parent_session_id: meta.parent_session_id,
        start_time: meta.start_time,
        stats: meta.stats,
        token_usage: meta.token_usage,
        config: {
          model_name: config?.model_name,
          active_model: config?.active_model,
        },
      };
    } catch {
      return null; // being written
    }
  });
  addTurns(rows, mistralUsage(sessions));
}

// Adds finished requests, then the days that only a prompt history knows.
function addTurns(rows, turns, history = []) {
  const prompts = promptCounter();
  for (const prompt of history) prompts.add(...prompt);
  const known = new Set();
  let model;
  for (const m of turns) {
    rows.add(localDate(m.time), m.model, m.tokens, m.requests, m.time);
    known.add(localDate(m.time));
    model = m.model;
  }
  addPromptDays(rows, known, prompts.days, model);
}

// ---------- HTTP ----------

const remote = { openai, anthropic, grokteam: cursor, xai };
async function geminiLocal({ rows }) {
  const paths = await logFiles(
    (await homeRoots()).map((root) => join(root, ".gemini", "tmp")),
    /^(session-.*\.jsonl?|logs\.json)$/,
  );
  const seen = new Map();
  const prompts = promptCounter();
  for (const path of paths) {
    const visit = (entry) => {
      const m = geminiUsage(entry);
      if (m) seen.set(m.id, m);
    };
    if (path.endsWith(".jsonl")) await readEntries(path, ['"tokens"'], visit);
    else {
      let session;
      try {
        session = JSON.parse(await readFile(path, "utf8"));
      } catch {
        continue;
      }
      // logs.json lists every prompt and outlives the sessions.
      if (Array.isArray(session))
        for (const entry of session)
          prompts.add(Date.parse(entry?.timestamp), entry?.sessionId);
      else for (const m of session?.messages ?? []) visit(m);
    }
  }
  const known = new Set();
  let model;
  for (const m of seen.values()) {
    rows.add(localDate(m.time), m.model, m.tokens, 1, m.time);
    known.add(localDate(m.time));
    model = m.model;
  }
  addPromptDays(rows, known, prompts.days, model);
}
const local = {
  "gemini-local": geminiLocal,
  "codex-local": codexLocal,
  "claude-local": claudeLocal,
  "mistral-local": mistralLocal,
  "grok-local": grokLocal,
  "grokbuild-local": grokBuildLocal,
  ...Object.fromEntries(
    Object.keys(tools).map((id) => [id, (scan) => toolLocal(id, scan)]),
  ),
};
const running = new Map();

function checkOrigin(req) {
  let origin;
  try {
    origin = new URL(req.headers.origin);
  } catch {
    /* missing or "null" */
  }
  const site = req.headers["sec-fetch-site"];
  if (
    !origin ||
    origin.host !== req.headers.host ||
    (site && site !== "same-origin")
  ) {
    throw new HttpError(403, "Requests must come from this app.");
  }
}

function checkLocal(req) {
  if (process.env.WRAPPED_LOCAL !== "1") {
    throw new HttpError(
      403,
      "Local logs are off. Start the app with WRAPPED_LOCAL=1 to turn them on.",
    );
  }
  const address = req.socket.remoteAddress ?? "";
  const loopback = address === "::1" || /^(::ffff:)?127\./.test(address);
  // The Host check stops DNS rebinding; forwarding headers mean a proxy is hiding the real client.
  const host = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(
    req.headers.host ?? "",
  );
  const proxied = Object.keys(req.headers).some(
    (h) =>
      h === "forwarded" ||
      h === "via" ||
      h.startsWith("x-forwarded-") ||
      h === "x-real-ip",
  );
  if (!loopback || !host || proxied)
    throw new HttpError(403, "Local logs can only be read from this computer.");
}

async function readBody(req) {
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? ""))
    throw new HttpError(415, "Send JSON.");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "The request is too large.");
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    /* handled below */
  }
  if (!body || typeof body !== "object")
    throw new HttpError(400, "Send valid JSON.");
  return body;
}

async function usage(req, signal) {
  if (req.method !== "POST") throw new HttpError(405, "Use POST.");
  checkOrigin(req);
  const { provider, year: rawYear, key: rawKey } = await readBody(req);
  const year = Number(rawYear);
  if (year !== wrappedYear)
    throw new HttpError(400, "AI Wrapped only supports 2026.");

  if (Object.hasOwn(local, provider)) {
    checkLocal(req);
    const id = `${provider}:${year}`;
    if (!running.has(id)) {
      // share one scan between simultaneous requests
      const rows = rowSet(year);
      running.set(
        id,
        local[provider]({ year, rows, notes: [] })
          .then(() => rows.list())
          .finally(() => running.delete(id)),
      );
    }
    return running.get(id);
  }
  if (!Object.hasOwn(remote, provider))
    throw new HttpError(400, "Unknown provider.");
  const key = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!/^[\x21-\x7e]{8,1024}$/.test(key))
    throw new HttpError(400, "Enter a valid admin key.");
  const rows = rowSet(year);
  await remote[provider]({ year, key, signal, rows });
  return rows.list();
}

export async function api(req, res, next) {
  const path = (req.originalUrl ?? req.url ?? "").split("?")[0];
  if (path !== "/api/usage" && next) return next();

  const abort = new AbortController();
  res.on("close", () => abort.abort());
  let status = 200;
  let body;
  try {
    if (path !== "/api/usage") throw new HttpError(404, "Not found.");
    body = { rows: await usage(req, abort.signal) };
  } catch (error) {
    // Unexpected errors can contain paths or data, so only our own messages are shown.
    status = error instanceof HttpError ? error.status : 500;
    body = {
      error:
        error instanceof HttpError
          ? error.message
          : "Could not read usage data.",
    };
  }
  if (res.destroyed) return;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...(status === 405 && { allow: "POST" }),
    ...(status === 413 && { connection: "close" }),
  });
  res.end(JSON.stringify(body));
}

// For the local export command only. HTTP callers still pass through checkLocal.
// Things the user should know are added to `notes`.
export async function scanHistory(provider, year, notes = []) {
  if (!Object.hasOwn(local, provider))
    throw new Error("Unsupported local provider");
  const rows = rowSet(year);
  await local[provider]({ year, rows, notes });
  return rows.list();
}
