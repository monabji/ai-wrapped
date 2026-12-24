import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { zstdCompressSync } from "node:zlib";
import { api, scanHistory } from "./server.mjs";

process.env.TZ = "UTC";
const realFetch = globalThis.fetch;
const KEY = "secret-admin-key";
let server, home, port;

before(async () => {
  home = await mkdtemp(join(tmpdir(), "wrapped-"));
  // Account folders are discovered under the home directory, so isolate it.
  process.env.HOME = process.env.USERPROFILE = home;
  delete process.env.TOKENFLEX_CODEX_HOMES;
  delete process.env.TOKENFLEX_CLAUDE_HOMES;
  process.env.CODEX_HOME = join(home, "codex");
  process.env.CLAUDE_CONFIG_DIR = join(home, "claude");
  process.env.XDG_DATA_HOME = join(home, "data");
  server = http.createServer((req, res) =>
    api(req, res, () => res.end("next")),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
});
after(async () => {
  server.close();
  await rm(home, { recursive: true });
});
beforeEach(() => {
  process.env.WRAPPED_LOCAL = "1";
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

function post(
  body,
  headers = {},
  { method = "POST", path = "/api/usage" } = {},
) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        port,
        host: "127.0.0.1",
        method,
        path,
        headers: {
          host: `localhost:${port}`,
          origin: `http://localhost:${port}`,
          "content-type": "application/json",
          ...headers,
        },
      },
      async (res) => {
        let text = "";
        for await (const chunk of res) text += chunk;
        resolve({
          status: res.statusCode,
          text,
          json: text.startsWith("{") ? JSON.parse(text) : null,
        });
      },
    );
    req.on("error", reject);
    req.end(typeof body === "string" ? body : JSON.stringify(body));
  });
}

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const call = {
      url: new URL(url),
      headers: init.headers,
      body: init.body && JSON.parse(init.body),
    };
    calls.push(call);
    assert.equal(init.redirect, "error");
    const result = handler(call, calls.length);
    return result instanceof Response ? result : Response.json(result);
  };
  return calls;
}
const lines = (...entries) =>
  entries.map((e) => JSON.stringify(e)).join("\n") + "\n";

test("passes other paths on and validates requests", async () => {
  assert.equal((await post("", {}, { path: "/" })).text, "next");
  assert.equal((await post("", {}, { method: "GET" })).status, 405);
  assert.equal((await post("{")).status, 400);
  assert.equal((await post("null")).status, 400);
  assert.equal((await post({}, { "content-type": "text/plain" })).status, 415);
  assert.equal((await post("x".repeat(20_000))).status, 413);
  assert.equal(
    (await post({ provider: "constructor", year: 2026, key: KEY })).status,
    400,
  );
  assert.equal(
    (await post({ provider: "openai", year: 1999, key: KEY })).status,
    400,
  );
  assert.equal(
    (await post({ provider: "openai", year: 2026, key: "bad\nkey-value" }))
      .status,
    400,
  );
});

test("guards local logs", async () => {
  const body = { provider: "codex-local", year: 2026 };
  for (const headers of [
    { origin: "http://evil.example" },
    { origin: "null" },
    { "sec-fetch-site": "cross-site" },
    { host: "evil.example", origin: "http://evil.example" },
    { "x-forwarded-for": "1.2.3.4" },
  ])
    assert.equal(
      (await post(body, headers)).status,
      403,
      JSON.stringify(headers),
    );
  delete process.env.WRAPPED_LOCAL;
  assert.match((await post(body)).json.error, /WRAPPED_LOCAL=1/);
});

test("codex: reads plain and compressed logs without repeats or fork history", async () => {
  const dir = join(home, "codex/sessions/2026/06/15");
  await mkdir(dir, { recursive: true });
  const timestamp = "2026-06-15T12:00:00Z";
  const meta = (id, forked_from_id) => ({
    timestamp,
    type: "session_meta",
    payload: { id, forked_from_id },
  });
  const turn = { timestamp, type: "turn_context", payload: { model: "gpt-x" } };
  const count = (total, last) => ({
    timestamp,
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          input_tokens: total,
          cached_input_tokens: 5,
          output_tokens: 10,
        },
        last_token_usage: {
          input_tokens: last,
          cached_input_tokens: 5,
          output_tokens: 10,
        },
      },
    },
  });
  await writeFile(
    join(dir, "rollout-a.jsonl.zst"),
    zstdCompressSync(
      lines(meta("a"), turn, count(100, 100), count(100, 100), count(300, 200)),
    ),
  );
  await writeFile(
    join(dir, "rollout-b.jsonl"),
    lines(
      meta("b", "a"),
      meta("a"),
      turn,
      count(100, 100),
      count(300, 200),
      count(350, 50),
    ) + '{"token_count"',
  );
  const { json } = await post({ provider: "codex-local", year: 2026 });
  assert.deepEqual(json, {
    rows: [
      {
        date: "2026-06-15",
        tokens: 380,
        timeBands: [0, 0, 380, 0],
        requests: 3,
        model: "gpt-x",
      },
    ],
  });
  assert.equal(
    (await post({ provider: "codex-local", year: 2025 })).status,
    400,
  );
});

test("claude: counts each response once", async () => {
  const dir = join(home, "claude/projects/p/s/subagents");
  await mkdir(dir, { recursive: true });
  const entry = (id, output_tokens, model = "claude-x") => ({
    type: "assistant",
    timestamp: "2026-06-15T12:00:00Z",
    requestId: "r",
    message: {
      id,
      model,
      content: "private prompt",
      usage: {
        input_tokens: 1,
        output_tokens,
        cache_creation_input_tokens: 20,
        cache_read_input_tokens: 300,
      },
    },
  });
  await writeFile(
    join(dir, "../../a.jsonl"),
    lines(entry("m1", 2), entry("m1", 9), entry("m0", 5, "<synthetic>")),
  );
  await writeFile(join(dir, "b.jsonl"), lines(entry("m1", 9), entry("m2", 9)));
  const { json, text } = await post({ provider: "claude-local", year: 2026 });
  assert.deepEqual(json, {
    rows: [
      {
        date: "2026-06-15",
        tokens: 660,
        timeBands: [0, 0, 660, 0],
        requests: 2,
        model: "claude-x",
      },
    ],
  });
  assert.doesNotMatch(text, /private/);
});

test("claude: fills deleted days from saved stats", async () => {
  const root = join(home, ".claude-old");
  await mkdir(join(root, "projects/p"), { recursive: true });
  const day = (date, tokens) => ({
    date,
    tokensByModel: { "claude-old": tokens },
  });
  // Every overlapping day is counted twice in the stats, so older days are halved.
  await writeFile(
    join(root, "projects/p/a.jsonl"),
    lines(
      ...[1, 2, 3].map((n) => ({
        type: "assistant",
        timestamp: `2026-05-0${n}T12:00:00Z`,
        requestId: "r",
        message: {
          id: "old" + n,
          model: "claude-old",
          usage: { input_tokens: 100 },
        },
      })),
    ),
  );
  const stats = JSON.stringify({
    version: 5,
    dailyModelTokens: [
      day("2025-12-31", 10),
      day("2026-01-10", 400),
      day("2026-05-01", 200),
      day("2026-05-02", 200),
      day("2026-05-03", 200),
      { date: "bad", tokensByModel: null },
    ],
  });
  await writeFile(join(root, "stats-cache.json"), stats);
  try {
    const old = async () =>
      (await scanHistory("claude-local", 2026)).filter(
        (r) => r.model === "claude-old",
      );
    const rows = await old();
    assert.deepEqual(
      rows.map((r) => [r.date, r.tokens]),
      [
        ["2026-01-10", 200],
        ["2026-05-01", 100],
        ["2026-05-02", 100],
        ["2026-05-03", 100],
      ],
    );
    assert.deepEqual(
      rows.map((r) => r.estimated),
      [true, undefined, undefined, undefined],
    );
    await writeFile(join(root, "stats-cache.json"), "broken");
    assert.equal((await old()).length, 3);
  } finally {
    await rm(root, { recursive: true });
  }
});

test("opencode: merges both message tables", async () => {
  assert.equal(
    (await post({ provider: "opencode-local", year: 2026 })).status,
    404,
  );
  await mkdir(join(home, "data/opencode"), { recursive: true });
  const db = new DatabaseSync(join(home, "data/opencode/opencode.db"));
  db.exec(
    "CREATE TABLE message (id, time_created, data); CREATE TABLE session_message (id, type, time_created, data)",
  );
  const created = Date.parse("2026-06-15T12:00:00Z");
  const tokens = {
    input: 1,
    output: 2,
    reasoning: 3,
    cache: { read: 4, write: 5 },
  };
  db.prepare("INSERT INTO message VALUES (?, ?, ?)").run(
    "1",
    created,
    JSON.stringify({
      role: "assistant",
      modelID: "m",
      tokens,
      time: { created },
    }),
  );
  const insert = db.prepare(
    "INSERT INTO session_message VALUES (?, 'assistant', ?, ?)",
  );
  for (const [id, time] of [
    ["1", created],
    ["2", created + 1],
  ]) {
    insert.run(
      id,
      time,
      JSON.stringify({ model: { id: "m" }, tokens, time: { created: time } }),
    );
  }
  db.close();
  const { json } = await post({ provider: "opencode-local", year: 2026 });
  assert.deepEqual(json, {
    rows: [
      {
        date: "2026-06-15",
        tokens: 30,
        timeBands: [0, 0, 30, 0],
        requests: 2,
        model: "m",
      },
    ],
  });
});

test("openai: follows pages", async () => {
  const calls = mockFetch((_, n) => ({
    data: [
      {
        start_time: Date.UTC(2026, 0, n) / 1000,
        results: [
          {
            model: "gpt-x",
            input_tokens: 10,
            input_cached_tokens: 5,
            output_tokens: 3,
            num_model_requests: 2,
          },
        ],
      },
    ],
    has_more: n === 1,
    next_page: n === 1 ? "p2" : null,
  }));
  const { json } = await post({ provider: "openai", year: 2026, key: KEY });
  assert.deepEqual(
    json.rows,
    ["2026-01-01", "2026-01-02"].map((date) => ({
      date,
      tokens: 13,
      requests: 2,
      model: "gpt-x",
    })),
  );
  assert.equal(calls[1].url.searchParams.get("page"), "p2");
  assert.equal(calls[0].headers.authorization, `Bearer ${KEY}`);
});

const usage = {
  uncached_input_tokens: 1,
  cache_read_input_tokens: 2,
  cache_creation: {
    ephemeral_1h_input_tokens: 3,
    ephemeral_5m_input_tokens: 4,
  },
  output_tokens: 5,
};
const legacy = {
  data: [
    {
      starting_at: "2026-02-03T00:00:00Z",
      results: [{ model: "claude-x", ...usage }],
    },
  ],
  has_more: false,
};

test("anthropic: uses analytics, or the legacy report when analytics is unavailable", async () => {
  let calls = mockFetch((_, n) => ({
    data:
      n === 1
        ? [
            {
              starting_at: "2026-01-02T00:00:00Z",
              group: { model: "claude-x" },
              usage: { ...usage, requests: 7 },
            },
          ]
        : [],
    has_more: false,
  }));
  let { json } = await post({ provider: "anthropic", year: 2026, key: KEY });
  assert.deepEqual(json.rows, [
    { date: "2026-01-02", tokens: 15, requests: 7, model: "claude-x" },
  ]);
  for (const { url } of calls) {
    assert.equal(url.pathname, "/v1/organizations/analytics/usage");
    const days =
      (Date.parse(url.searchParams.get("ending_at")) -
        Date.parse(url.searchParams.get("starting_at"))) /
      86_400_000;
    assert.ok(days > 0 && days <= 31);
  }
  calls = mockFetch((_, n) =>
    n === 1 ? new Response("", { status: 404 }) : legacy,
  );
  ({ json } = await post({ provider: "anthropic", year: 2026, key: KEY }));
  assert.deepEqual(json.rows, [
    { date: "2026-02-03", tokens: 15, requests: 0, model: "claude-x" },
  ]);
  assert.equal(
    calls[1].url.pathname,
    "/v1/organizations/usage_report/messages",
  );
});

test("cursor: reads events in 30-day windows", async () => {
  const calls = mockFetch((_, n) => ({
    usageEvents:
      n === 1
        ? [
            {
              timestamp: String(Date.UTC(2026, 0, 1)),
              model: "m",
              tokenUsage: {
                inputTokens: 1,
                outputTokens: 2,
                cacheReadTokens: 3,
                cacheWriteTokens: 4,
              },
            },
            { timestamp: String(Date.UTC(2026, 0, 1)), model: "m" },
          ]
        : [],
    pagination: { hasNextPage: false },
  }));
  const { json } = await post({ provider: "grokteam", year: 2026, key: KEY });
  assert.deepEqual(json.rows, [
    { date: "2026-01-01", tokens: 10, requests: 2, model: "m" },
  ]);
  const days = Math.min(
    365,
    Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 86400000) + 1,
  );
  assert.equal(calls.length, Math.ceil(days / 30));
  assert.equal(calls.at(-1).body.endDate, Date.UTC(2026, 0, 1 + days) - 1);
});

test("xai: finds the team and splits incomplete ranges", async () => {
  let limited = false;
  const calls = mockFetch(({ url, body }) => {
    if (url.pathname.endsWith("/validation"))
      return { scope: "SCOPE_TEAM", scopeId: "team" };
    const {
      values: [{ name }],
      timeRange,
    } = body.analyticsRequest;
    if (!limited)
      return ((limited = true), { limitReached: true, timeSeries: [] });
    if (!timeRange.startTime.startsWith("2026-01-01"))
      return { timeSeries: [] };
    const dataPoints = [{ timestamp: "2026-01-01T00:00:00Z", values: [4] }];
    return {
      timeSeries:
        name === "units"
          ? [
              { group: ["Prompt text tokens", "Chat grok-x"], dataPoints },
              { group: ["Images", "Chat grok-x"], dataPoints },
            ]
          : [{ group: ["Chat grok-x"], dataPoints }],
    };
  });
  const { json } = await post({ provider: "xai", year: 2026, key: KEY });
  assert.deepEqual(json.rows, [
    { date: "2026-01-01", tokens: 4, requests: 4, model: "grok-x" },
  ]);
  assert.equal(calls.length, 5);
});

test("provider errors do not expose the key or response", async () => {
  mockFetch(() => new Response(`bad ${KEY}`, { status: 401 }));
  const { status, text } = await post({
    provider: "openai",
    year: 2026,
    key: KEY,
  });
  assert.equal(status, 401);
  assert.doesNotMatch(text, /secret/);
});

test("local scans combine every account folder", async () => {
  const session = (id, tokens) =>
    [
      { type: "session_meta", payload: { id } },
      {
        type: "event_msg",
        timestamp: "2026-09-09T10:00:00Z",
        payload: {
          type: "token_count",
          info: {
            last_token_usage: { input_tokens: tokens, output_tokens: 0 },
          },
        },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n");
  // ~/.codex-work holds a second account plus a copy of the first one's session.
  for (const [dir, id, tokens] of [
    [".codex", "multi-a", 11],
    [".codex-work", "multi-a", 11],
    [".codex-work", "multi-b", 31],
  ]) {
    await mkdir(join(home, dir, "sessions"), { recursive: true });
    await writeFile(
      join(home, dir, "sessions", `rollout-${id}.jsonl`),
      session(id, tokens),
    );
  }
  const rows = await scanHistory("codex-local", 2026);
  const day = rows.filter((row) => row.date === "2026-09-09");
  assert.equal(
    day.reduce((sum, row) => sum + row.tokens, 0),
    42,
  );
});
