import { cachedClaudeDays } from "./claude-stats.js";
import { codexAccountDays, missingCodexDays } from "./codex-account.mjs";
import { wrappedYear } from "./stats.js";
// Usage API middleware: node builtins only. Never logs keys, prompts or upstream bodies.
import { createReadStream } from "node:fs";
import { geminiUsage } from "./gemini.js";
import { readdir, stat, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import zlib from "node:zlib";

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

async function logFiles(roots, pattern) {
  const files = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return;
      throw error;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory())
        await walk(path); // Dirents do not follow symlinks
      else if (entry.isFile() && pattern.test(entry.name)) files.push(path);
    }
  }
  for (const root of roots) await walk(root);
  return files;
}

// Parses only lines containing one of the markers; everything else, including prompts, is dropped.
async function readEntries(path, markers, visit) {
  // Node before 22.15 cannot read zstd. The connector says so.
  if (path.endsWith(".zst") && !zlib.createZstdDecompress) return;
  const source = createReadStream(path);
  let input = source;
  if (path.endsWith(".zst")) {
    input = zlib.createZstdDecompress();
    source.on("error", (error) => input.destroy(error));
    source.pipe(input);
  }
  let failure;
  input.on("error", (error) => {
    failure = error;
  });
  try {
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      if (!markers.some((marker) => line.includes(marker))) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      } // partially written line
      if (entry) visit(entry);
    }
  } catch (error) {
    failure ??= error;
  } finally {
    source.destroy();
  }
  // A log may be rotated away or still being compressed: keep what was readable.
  if (
    failure &&
    !["ENOENT", "EACCES"].includes(failure.code) &&
    !String(failure.code).startsWith("ZSTD")
  )
    throw failure;
}

// Numeric summaries of unchanged files are kept in memory, so repeat requests are quick.
const cache = new Map();
async function parseAll(files, parse) {
  const results = new Array(files.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (next < files.length) {
        const i = next++;
        const info = await stat(files[i]).catch(() => null);
        if (!info) continue;
        const version = `${info.size}:${info.mtimeMs}`;
        const hit = cache.get(files[i]);
        if (hit?.version === version) {
          results[i] = hit.value;
          continue;
        }
        results[i] = await parse(files[i]);
        cache.set(files[i], { version, value: results[i] });
      }
    }),
  );
  return results.filter(Boolean);
}

async function parseCodex(path) {
  const session = { id: path, parent: null, events: [] };
  let seenMeta = false;
  let model;
  let previous = "";
  let previousTotal = 0;
  await readEntries(
    path,
    ['"token_count"', '"turn_context"', '"session_meta"'],
    ({ type, timestamp, payload }) => {
      if (type === "session_meta" && !seenMeta) {
        // later ones are copied from the forked parent
        seenMeta = true;
        session.id = payload?.id ?? path;
        session.parent = payload?.forked_from_id ?? null;
      } else if (type === "turn_context") {
        model = payload?.model ?? model;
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
        const sum = (u) => num(u?.input_tokens) + num(u?.output_tokens); // cached and reasoning are subsets
        if (key === previous) return; // repeated when only rate limits change
        const tokens = last ? sum(last) : num(sum(total) - previousTotal);
        previous = key;
        previousTotal = sum(total);
        if (tokens)
          session.events.push({
            key,
            time: Date.parse(timestamp),
            model,
            tokens,
          });
      }
    },
  );
  return session;
}

// Every account's home: the default, the tool's own override, siblings such as ~/.codex-work,
// and any listed in `extra`. Overlapping copies are safe: logs are de-duplicated by id.
async function accountHomes(name, override, extra) {
  const entries = await readdir(homedir()).catch(() => []);
  const sibling = new RegExp(`^\\.${name}[-_].+`);
  return [
    ...new Set(
      [
        join(homedir(), `.${name}`),
        override,
        ...entries
          .filter((entry) => sibling.test(entry))
          .sort()
          .map((entry) => join(homedir(), entry)),
        ...(extra?.split(delimiter) ?? []),
      ].filter(Boolean),
    ),
  ];
}

async function codexLocal({ rows }) {
  const homes = await accountHomes(
    "codex",
    process.env.CODEX_HOME,
    process.env.TOKENFLEX_CODEX_HOMES,
  );
  const files = await logFiles(
    homes.flatMap((home) => [
      join(home, "sessions"),
      join(home, "archived_sessions"),
    ]),
    /^rollout-.*\.jsonl(\.zst)?$/,
  );
  const account = await codexAccountDays(homes);
  if (!files.length && !account.size)
    throw new HttpError(404, "No Codex logs were found on this computer.");
  const sessions = new Map();
  for (const session of await parseAll(files, parseCodex)) {
    // The same session can exist both plain and compressed or archived.
    if (!(sessions.get(session.id)?.events.length >= session.events.length))
      sessions.set(session.id, session);
  }
  const known = new Map();
  for (const { parent, events } of sessions.values()) {
    const inherited = sessions.get(parent)?.events ?? [];
    let skip = 0; // a fork replays its parent's history first
    while (skip < events.length && events[skip].key === inherited[skip]?.key)
      skip++;
    for (const e of events.slice(skip))
      if (e.time) {
        const date = localDate(e.time);
        rows.add(date, e.model, e.tokens, 1, e.time);
        known.set(date, (known.get(date) ?? 0) + e.tokens);
      }
  }
  for (const [date, tokens] of missingCodexDays(known, account))
    rows.add(date, "unknown", tokens, 0);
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

async function claudeLocal({ rows }) {
  const roots = [
    ...(await accountHomes(
      "claude",
      process.env.CLAUDE_CONFIG_DIR,
      process.env.TOKENFLEX_CLAUDE_HOMES,
    )),
    join(homedir(), ".config", "claude"),
  ];
  const all = new Map();
  const cached = new Map(); // copied account folders hold the same days
  const prompts = promptCounter();
  const activity = new Set();
  for (const root of new Set(roots)) {
    const files = await logFiles([join(root, "projects")], /\.jsonl$/);
    const own = new Map();
    for (const found of await parseAll(files, parseClaude))
      for (const [key, value] of found) keepLargest(own, key, value);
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

async function opencodeLocal({ year, rows }) {
  const dir = join(
    process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
    "opencode",
  );
  const names = await readdir(dir).catch(() => []);
  const files = names
    .filter((name) => /^opencode[\w.-]*\.db$/.test(name))
    .map((name) => join(dir, name));
  if (!files.length)
    throw new HttpError(
      404,
      "No OpenCode database was found on this computer.",
    );
  const { DatabaseSync } = await import("node:sqlite");
  // Only numeric usage fields, model and time leave SQLite; message content is never selected.
  const fields = `json_extract(data, '$.time.created') AS time,
    json_extract(data, '$.tokens.input') AS input, json_extract(data, '$.tokens.output') AS output,
    json_extract(data, '$.tokens.reasoning') AS reasoning,
    json_extract(data, '$.tokens.cache.read') AS cacheRead, json_extract(data, '$.tokens.cache.write') AS cacheWrite`;
  const queries = {
    message: `SELECT ${fields}, json_extract(data, '$.modelID') AS model FROM message
      WHERE time_created BETWEEN ? AND ? AND json_extract(data, '$.role') = 'assistant'`,
    session_message: `SELECT ${fields}, json_extract(data, '$.model.id') AS model FROM session_message
      WHERE time_created BETWEEN ? AND ? AND type = 'assistant'`,
  };
  const seen = new Set(); // migrated messages are in both tables; forks copy them
  for (const file of files) {
    const db = new DatabaseSync(file, { readOnly: true, timeout: 2000 });
    try {
      const tables = new Set(
        db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all()
          .map((t) => t.name),
      );
      for (const [table, sql] of Object.entries(queries)) {
        if (!tables.has(table)) continue;
        for (const m of db
          .prepare(sql)
          .iterate(
            +new Date(year, 0, 1) - DAY,
            +new Date(year + 1, 0, 1) + DAY,
          )) {
          const counts = [
            m.input,
            m.output,
            m.reasoning,
            m.cacheRead,
            m.cacheWrite,
          ].map(num);
          const tokens = counts.reduce((a, b) => a + b);
          const key = [m.time, m.model, ...counts].join();
          if (!tokens || !m.time || seen.has(key)) continue;
          seen.add(key);
          rows.add(localDate(m.time), m.model, tokens, 1, m.time);
        }
      }
    } finally {
      db.close();
    }
  }
}

// ---------- HTTP ----------

const remote = { openai, anthropic, cursor, xai };
async function geminiLocal({ rows }) {
  const paths = await logFiles(
    [join(homedir(), ".gemini", "tmp")],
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
  "opencode-local": opencodeLocal,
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
        local[provider]({ year, rows })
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
export async function scanHistory(provider, year) {
  if (!Object.hasOwn(local, provider))
    throw new Error("Unsupported local provider");
  const rows = rowSet(year);
  await local[provider]({ year, rows });
  return rows.list();
}
