// The coding tools read by tools.mjs, each with files shaped like its own.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import zlib from "node:zlib";
import { scanHistory } from "./server.mjs";
import { localTools, readSaved, sources } from "./stats.js";
import { tools } from "./tools.mjs";

process.env.TZ = "UTC";
const home = await mkdtemp(join(tmpdir(), "tools-"));
process.env.HOME = process.env.USERPROFILE = home;
for (const name of Object.keys(process.env))
  if (
    /^(XDG|COPILOT|CLINE|KIMI|PI|GOOSE|HERMES|MUSE|OPENCLAW|OPENCODE|ANTIGRAVITY|T3CODE|WSL)_/.test(
      name,
    )
  )
    delete process.env[name];
after(() => rm(home, { recursive: true }));
beforeEach(async () => {
  await rm(home, { recursive: true });
  await mkdir(home);
});

const lines = (...entries) => entries.map((e) => JSON.stringify(e)).join("\n");
async function write(path, content) {
  await mkdir(join(home, path, ".."), { recursive: true });
  await writeFile(
    join(home, path),
    typeof content === "string" ? content : JSON.stringify(content),
  );
}
async function database(path, sql, ...inserts) {
  await mkdir(join(home, path, ".."), { recursive: true });
  const db = new DatabaseSync(join(home, path));
  db.exec(sql);
  for (const [insert, ...values] of inserts) db.prepare(insert).run(...values);
  db.close();
}
const scan = async (tool, notes) =>
  (await scanHistory(tool + "-local", 2026, notes)).map((r) => [
    r.date,
    r.model,
    r.tokens,
    r.requests,
  ]);
const time = "2026-05-01T12:00:00.000Z";
const at = Date.parse(time);

// A protobuf message from { field: number | string | message | bytes | list of these }.
function message(fields) {
  const varint = (n) => {
    const bytes = [];
    for (; n > 127; n = Math.floor(n / 128)) bytes.push((n % 128) + 128);
    return Buffer.from([...bytes, n]);
  };
  return Buffer.concat(
    Object.entries(fields).flatMap(([field, values]) =>
      [values].flat().map((value) => {
        if (typeof value === "number")
          return Buffer.concat([varint(field * 8), varint(value)]);
        const bytes = Buffer.isBuffer(value)
          ? value
          : typeof value === "string"
            ? Buffer.from(value)
            : message(value);
        return Buffer.concat([
          varint(field * 8 + 2),
          varint(bytes.length),
          bytes,
        ]);
      }),
    ),
  );
}

test("every tool has a name, a reader and says when it is not there", async () => {
  for (const id of Object.keys(tools)) assert.ok(sources[id], id);
  for (const name of localTools) {
    if (!tools[name + "-local"]) continue;
    await assert.rejects(scan(name), { status: 404 });
  }
});

const antigravityTables = `CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
  CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB);
  CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);`;
const seconds = (offset = 0) => ({ 1: at / 1000 + offset });
test("antigravity: a request listed with its step, generation and retry counts once", async () => {
  const usage = { 1: 1318, 2: 100, 3: 30, 4: 5, 5: 1000, 9: 10, 10: 20 };
  const named = { ...usage, 2: 200, 11: "response-1" };
  await database(
    ".gemini/antigravity/conversations/chat.db",
    antigravityTables,
    [
      "INSERT INTO steps VALUES (?, ?)",
      200, // more than one byte
      message({
        8: seconds(),
        9: usage,
        24: { 12: "Gemini 3.8 Flash (High)" },
      }),
    ],
    [
      "INSERT INTO steps VALUES (?, ?)",
      201,
      message({ 8: seconds(60), 9: named }),
    ],
    // Steps without usage, and unreadable data.
    ["INSERT INTO steps VALUES (?, ?)", 202, null],
    ["INSERT INTO steps VALUES (?, ?)", 203, Buffer.from([255, 255, 255])],
    [
      "INSERT INTO gen_metadata VALUES (?, ?)",
      0,
      message({
        1: { 4: usage, 17: { 2: usage }, 19: "gemini-3.8-flash-high" },
        2: Buffer.from([200, 1]),
      }),
    ],
    [
      "INSERT INTO gen_metadata VALUES (?, ?)",
      1,
      // The first try failed after 50 tokens, and is listed next to the second.
      message({
        1: { 4: named, 17: [{ 2: named }, { 2: { 2: 50, 11: "response-0" } }] },
        2: 201,
      }),
    ],
  );
  // T3 Code keeps one folder per account, and a copy of a chat is not counted again.
  const account = ".t3/userdata/providers/antigravity/a/antigravity-acp/";
  await database(
    account + "conversations/other.db",
    antigravityTables,
    [
      "INSERT INTO gen_metadata VALUES (?, ?)",
      0,
      message({ 1: { 3: 1402, 4: { 2: 7 } } }),
    ],
    ["INSERT INTO gen_metadata VALUES (?, ?)", 1, message({ 1: { 4: named } })],
    [
      "INSERT INTO trajectory_metadata_blob VALUES (?, ?)",
      "main",
      message({ 2: seconds(86400) }),
    ],
  );
  await write(".gemini/antigravity/conversations/chat.pb", "x");
  await write(".gemini/antigravity/conversations/old.pb", "x");
  const notes = [];
  assert.deepEqual(await scan("antigravity", notes), [
    ["2026-05-01", "gemini-3.8-flash", 1135 + 1235 + 50, 3],
    ["2026-05-02", "claude-opus-5-5", 7, 1],
  ]);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^1 older Antigravity chat is/);
});

test("copilot: the CLI's log and database, and chats in VS Code", async () => {
  const usage = (inputTokens, outputTokens) => ({
    model: "gpt-x",
    inputTokens,
    outputTokens,
    cacheReadTokens: 10,
    cacheWriteTokens: 5,
    reasoningTokens: 3,
  });
  const event = (type, id, data) => ({ type, id, timestamp: time, data });
  await write(
    ".copilot/session-state/a/events.jsonl",
    lines(
      event("session.start", "0", { sessionId: "a" }),
      event("session.usage_record", "1", { usage: usage(100, 10) }),
      event("session.usage_record", "2", { usage: usage(200, 10) }),
      event("session.shutdown", "3", {
        modelMetrics: { "gpt-x": { usage: usage(300, 20) } },
      }),
    ),
  );
  // Before requests were logged one by one there were running totals.
  await write(
    ".copilot/session-state/b/events.jsonl",
    lines(
      event("session.shutdown", "1", {
        modelMetrics: { "gpt-old": { usage: usage(1000, 100) } },
      }),
      {
        ...event("session.shutdown", "2", {
          modelMetrics: { "gpt-old": { usage: usage(1500, 200) } },
        }),
        timestamp: "2026-05-02T12:00:00.000Z",
      },
    ),
  );
  const insert = `INSERT INTO assistant_usage_events
    (session_id, model, input_tokens, output_tokens, created_at) VALUES (?, ?, ?, ?, ?)`;
  await database(
    ".copilot/session-store.db",
    `CREATE TABLE assistant_usage_events (id INTEGER PRIMARY KEY, session_id TEXT, model TEXT,
      input_tokens INTEGER, output_tokens INTEGER, created_at TEXT)`,
    [insert, "a", "gpt-x", 100, 10, "2026-05-01 12:00:00"],
    [insert, "c", "gpt-x", 40, 2, "2026-05-01 12:00:00"],
  );
  const chat = "chatSessions/11.jsonl";
  await write(
    ".config/Code/User/workspaceStorage/w/" + chat,
    lines(
      { kind: 0, v: { requests: [] } },
      {
        kind: 2,
        k: ["requests"],
        v: [{ timestamp: at, modelId: "copilot/claude-x" }],
      },
      { kind: 2, k: ["requests", 0, "response"], v: ["private"] },
      { kind: 1, k: ["requests", 0, "completionTokens"], v: 5 },
      {
        kind: 1,
        k: ["requests", 0, "result"],
        v: { metadata: { promptTokens: 70, outputTokens: 1 } },
      },
      {
        kind: 2,
        k: ["requests"],
        v: [{ timestamp: at + 1, modelId: "other/model", promptTokens: 9 }],
      },
    ),
  );
  await write(
    ".config/Code/User/globalStorage/emptyWindowChatSessions/22.json",
    {
      requests: [
        {
          timestamp: at,
          modelId: "copilot/claude-x",
          promptTokens: 20,
          completionTokens: 1,
        },
      ],
    },
  );
  assert.deepEqual(await scan("copilot"), [
    ["2026-05-01", "claude-x", 75 + 21, 2],
    ["2026-05-01", "gpt-old", 1100, 1],
    ["2026-05-01", "gpt-x", 110 + 210 + 42, 3],
    ["2026-05-02", "gpt-old", 600, 1],
  ]);
});

test("cline, roo code and kilo code: tasks in any editor", async () => {
  const request = (ts, usage, modelInfo) => ({
    ts,
    type: "say",
    say: "api_req_started",
    text: JSON.stringify(usage),
    modelInfo,
  });
  const usage = {
    tokensIn: 100,
    tokensOut: 10,
    cacheReads: 50,
    cacheWrites: 5,
  };
  const messages = [
    { ts: at, type: "say", say: "text", text: "private" },
    request(at, usage, { modelId: "claude-x" }),
    request(at + 1, usage),
    request(at + 2, { request: "still running" }),
  ];
  const store = "User/globalStorage/";
  const history = [
    { role: "user", content: "<model>first</model> … <model>gpt-y</model>" },
  ];
  for (const folder of [
    ".config/Cursor/" + store + "saoudrizwan.claude-dev/tasks/1/",
    ".vscode-server/data/" + store + "rooveterinaryinc.roo-cline/tasks/1/",
    "Library/Application Support/Code/" + store + "kilocode.kilo-code/tasks/1/",
  ]) {
    await write(folder + "ui_messages.json", messages);
    await write(folder + "api_conversation_history.json", history);
  }
  // The same task again, in another editor.
  await write(
    ".config/Code/" + store + "saoudrizwan.claude-dev/tasks/1/ui_messages.json",
    messages.slice(0, 2),
  );
  await write(".cline/data/sessions/s/s.messages.json", {
    messages: [
      { role: "user", ts: at, content: "private" },
      {
        role: "assistant",
        id: "m",
        ts: at,
        modelInfo: { id: "claude-cli" },
        metrics: { inputTokens: 100, outputTokens: 1, cacheReadTokens: 90 },
      },
    ],
  });
  assert.deepEqual(await scan("cline"), [
    ["2026-05-01", "claude-cli", 101, 1],
    ["2026-05-01", "claude-x", 165, 1],
    ["2026-05-01", "gpt-y", 165, 1],
  ]);
  // These two include cached tokens in the input.
  const once = [
    ["2026-05-01", "claude-x", 110, 1],
    ["2026-05-01", "gpt-y", 110, 1],
  ];
  assert.deepEqual(await scan("roocode"), once);
  await database(
    ".local/share/kilo/kilo.db",
    "CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT)",
    [
      "INSERT INTO message VALUES ('m', 's', ?, ?)",
      at,
      JSON.stringify({
        role: "assistant",
        modelID: "glm",
        time: { created: at },
        tokens: {
          input: 1,
          output: 2,
          reasoning: 3,
          cache: { read: 4, write: 5 },
        },
      }),
    ],
  );
  assert.deepEqual(await scan("kilocode"), [
    once[0],
    ["2026-05-01", "glm", 15, 1],
    once[1],
  ]);
});

test("pi and openclaw: the same records, in logs and in a database", async () => {
  const entry = (id, message) => ({
    type: "message",
    id,
    timestamp: time,
    message: {
      role: "assistant",
      model: "gpt-x",
      timestamp: at,
      usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, reasoning: 1 },
      ...message,
    },
  });
  const log = lines(
    { type: "session", id: "s" },
    entry("u", { role: "user" }),
    entry("a"),
  );
  await write(".pi/agent/sessions/project/1.jsonl", log);
  await write(".pi/agent/sessions/project/fork.jsonl", log); // repeats its parent
  await write(".omp/agent/sessions/project/2.jsonl", lines(entry("b")));
  assert.deepEqual(await scan("pi"), [["2026-05-01", "gpt-x", 20, 2]]);

  const agent = ".openclaw/agents/main/";
  await write(agent + "sessions/1.jsonl", log);
  await write(agent + "sessions/1.checkpoint.2.jsonl", lines(entry("z")));
  await write(
    agent + "sessions/2.jsonl.deleted.2026-05-01T12-00-00Z",
    lines(entry("b")),
  );
  const packed = Buffer.from(JSON.stringify(entry("c")));
  await database(
    agent + "agent/openclaw-agent.sqlite",
    "CREATE TABLE transcript_events (session_id TEXT, event_json TEXT, event_zstd BLOB)",
    [
      "INSERT INTO transcript_events VALUES ('1', ?, NULL)",
      JSON.stringify(entry("a")),
    ],
    [
      "INSERT INTO transcript_events VALUES ('1', NULL, ?)",
      zlib.zstdCompressSync(packed),
    ],
    [
      "INSERT INTO transcript_events VALUES ('1', ?, NULL)",
      JSON.stringify(entry("d", { model: "delivery-mirror" })),
    ],
  );
  assert.deepEqual(await scan("openclaw"), [["2026-05-01", "gpt-x", 30, 3]]);
});

test("amp: the ledger or the messages of a thread, whichever knows more", async () => {
  const threads = ".local/share/amp/threads/";
  const usage = {
    model: "claude-x",
    inputTokens: 1,
    outputTokens: 2,
    cacheReadInputTokens: 30,
  };
  const messages = [
    { role: "user", messageId: 0 },
    { role: "assistant", messageId: 1, usage },
  ];
  const event = { timestamp: "2026-05-02T12:00:00Z", model: "claude-x" };
  await write(threads + "T-1.json", {
    id: "T-1",
    created: at,
    messages,
    usageLedger: { events: [{ ...event, tokens: { input: 1, output: 2 } }] },
  });
  await write(threads + "T-2.json", {
    id: "T-2",
    created: at,
    messages,
    usageLedger: { events: [{ ...event, tokens: { input: 50, output: 2 } }] },
  });
  assert.deepEqual(await scan("amp"), [
    ["2026-05-01", "claude-x", 33, 1],
    ["2026-05-02", "claude-x", 52, 1],
  ]);
});

test("kimi: the old and the new log format, without running totals", async () => {
  await write(".kimi/config.toml", 'default_model = "kimi-k3"\n');
  const status = (token_usage) => ({
    timestamp: at / 1000,
    message: {
      type: "StatusUpdate",
      payload: { message_id: "m", token_usage },
    },
  });
  await write(
    ".kimi/sessions/g/s/wire.jsonl",
    lines(
      { type: "metadata", protocol_version: "1.3" },
      status({ input_other: 5, output: 1 }),
      status({ input_other: 5, output: 9, input_cache_read: 100 }),
    ),
  );
  const record = (usageScope, input, time) => ({
    type: "usage.record",
    usageScope,
    model: "kimi-code/kimi-for-coding",
    time,
    usage: { inputOther: input, output: 1, inputCacheRead: 2 },
  });
  await write(
    ".kimi-code/sessions/w/s/agents/main/wire.jsonl",
    lines(
      record("turn", 10, at),
      record("turn", 20, at + 1),
      record("session", 30, at + 1),
    ),
  );
  assert.deepEqual(await scan("kimi"), [
    ["2026-05-01", "kimi-for-coding", 36, 2],
    ["2026-05-01", "kimi-k3", 114, 1],
  ]);
});

test("qwen and muse: one record per response", async () => {
  const qwen = (uuid, usageMetadata) => ({
    type: "assistant",
    uuid,
    sessionId: "s",
    timestamp: time,
    model: "qwen-x",
    usageMetadata,
  });
  const chat = lines(
    { type: "user", message: "private" },
    qwen("a", {
      promptTokenCount: 100,
      cachedContentTokenCount: 90,
      candidatesTokenCount: 10,
      thoughtsTokenCount: 4,
      totalTokenCount: 114,
    }),
    qwen("b", {
      promptTokenCount: 5,
      candidatesTokenCount: 5,
      totalTokenCount: 0,
    }),
  );
  await write(".qwen/projects/p/chats/s.jsonl", chat);
  await write(".qwen/projects/p/chats/archive/s.jsonl", chat);
  assert.deepEqual(await scan("qwen"), [["2026-05-01", "qwen-x", 124, 2]]);

  const event = (kind, model) => ({
    id: kind,
    recorded_at: at * 1000,
    payload_type: "runtime.session",
    payload: {
      event: {
        kind,
        model,
        usage: { input_tokens: 10, output_tokens: 1, cached_tokens: 9 },
      },
    },
  });
  await write(
    ".local/share/muse/sessions/2026/05/01/s/session.jsonl",
    lines(
      event("model_completed", "muse-x"),
      event("automated_review_completed", { model_id: "muse-x" }),
      event("workflow_child_lifecycle", "muse-x"),
    ),
  );
  assert.deepEqual(await scan("muse"), [["2026-05-01", "muse-x", 22, 2]]);
});

test("droid, goose, hermes and zed: one total per chat", async () => {
  await write(".factory/sessions/p/1.settings.json", {
    model: "custom:Claude-Opus-5.5-[Anthropic]-0",
    providerLockTimestamp: time,
    tokenUsage: {
      inputTokens: 1,
      outputTokens: 2,
      cacheReadTokens: 3,
      cacheCreationTokens: 4,
      thinkingTokens: 5,
    },
  });
  assert.deepEqual(await scan("droid"), [
    ["2026-05-01", "Claude-Opus-5.5", 15, 1],
  ]);

  // An early version, without the totals over the whole chat.
  await database(
    ".local/share/goose/sessions/sessions.db",
    `CREATE TABLE sessions (id TEXT PRIMARY KEY, created_at TIMESTAMP, model_config_json TEXT,
      total_tokens INTEGER, input_tokens INTEGER, output_tokens INTEGER)`,
    [
      "INSERT INTO sessions VALUES ('1', '2026-05-01 23:30:00', ?, 12, 8, 3)",
      '{"model_name":"gpt-x"}',
    ],
  );
  await database(
    "AppData/Roaming/Block/goose/data/sessions/sessions.db",
    `CREATE TABLE sessions (id TEXT PRIMARY KEY, created_at TIMESTAMP, model_config_json TEXT,
      total_tokens INTEGER, accumulated_total_tokens INTEGER)`,
    [
      "INSERT INTO sessions VALUES ('2', '2026-05-01 23:30:00', ?, 12, 500)",
      '{"model_name":"gpt-x"}',
    ],
  );
  assert.deepEqual(await scan("goose"), [["2026-05-01", "gpt-x", 512, 2]]);

  await database(
    ".hermes/profiles/work/state.db",
    `CREATE TABLE sessions (id TEXT PRIMARY KEY, started_at REAL, model TEXT, input_tokens INTEGER,
      output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER,
      reasoning_tokens INTEGER, api_call_count INTEGER)`,
    [
      "INSERT INTO sessions VALUES ('1', ?, 'hermes-x', 1, 2, 3, 4, 2, 6)",
      at / 1000 + 0.5,
    ],
  );
  // A search index of a kind this version of Node does not know.
  const db = new DatabaseSync(join(home, ".hermes/profiles/work/state.db"));
  db.enableDefensive?.(false);
  db.exec(`PRAGMA writable_schema = ON;
    INSERT INTO sqlite_master VALUES
      ('table', 'search', 'search', 0, 'CREATE VIRTUAL TABLE search USING missing(text)')`);
  db.close();
  assert.deepEqual(await scan("hermes"), [["2026-05-01", "hermes-x", 10, 6]]);

  const thread = (extra) =>
    Buffer.from(
      JSON.stringify({
        model: { provider: "zed.dev", model: "claude-x" },
        request_token_usage: {
          a: { input_tokens: 10 },
          b: { output_tokens: 5 },
        },
        ...extra,
      }),
    );
  const insert = "INSERT INTO threads VALUES (?, ?, ?, ?)";
  await database(
    "Library/Application Support/Zed/threads/threads.db",
    "CREATE TABLE threads (id TEXT PRIMARY KEY, updated_at TEXT, data_type TEXT, data BLOB)",
    [insert, "1", time, "zstd", zlib.zstdCompressSync(thread())],
    [
      insert,
      "2",
      time,
      "json",
      thread({ cumulative_token_usage: { input_tokens: 40 } }),
    ],
    [insert, "3", time, "json", thread({ imported: true })],
  );
  assert.deepEqual(await scan("zed"), [["2026-05-01", "claude-x", 55, 2]]);
});

test("one damaged file is reported and does not hide the others", async () => {
  const chats = ".gemini/antigravity/conversations/";
  await write(chats + "bad.db", "not a database".repeat(100));
  await assert.rejects(scan("antigravity"));
  await database(chats + "good.db", antigravityTables, [
    "INSERT INTO steps VALUES (1, ?)",
    message({ 8: seconds(), 9: { 1: 1402, 2: 9 } }),
  ]);
  const notes = [];
  assert.deepEqual(await scan("antigravity", notes), [
    ["2026-05-01", "claude-opus-5-5", 9, 1],
  ]);
  assert.deepEqual(notes, ["Some Antigravity files could not be read."]);
});

test("a database that is being written is read once it is free", async () => {
  const path = ".gemini/antigravity/conversations/busy.db";
  await database(path, antigravityTables, [
    "INSERT INTO steps VALUES (1, ?)",
    message({ 8: seconds(), 9: { 1: 1402, 2: 9 } }),
  ]);
  const writer = spawn(process.execPath, [
    "-e",
    `const { DatabaseSync } = require("node:sqlite");
     const db = new DatabaseSync(process.argv[1]);
     db.exec("BEGIN EXCLUSIVE");
     console.log("locked");
     setTimeout(() => db.exec("COMMIT"), 300);`,
    join(home, path),
  ]);
  await once(writer.stdout, "data");
  assert.equal((await scan("antigravity"))[0][2], 9);
});

test("binary data is read the same through the sqlite3 command", (t) => {
  if (spawnSync("sqlite3", ["--version"]).error)
    return t.skip("sqlite3 is not installed");
  const out = execFileSync(
    "sqlite3",
    [
      "-readonly",
      "-json",
      ":memory:",
      "SELECT hex(data) FROM (SELECT x'00ff' AS data)",
    ],
    { encoding: "utf8" },
  );
  assert.deepEqual(JSON.parse(out), [{ "hex(data)": "00FF" }]);
});

test("usage imported under an older name joins the tool's own", () => {
  const rows = [{ date: "2026-05-01", tokens: 1 }];
  assert.deepEqual(
    readSaved(
      JSON.stringify({
        2026: { antigravity: rows, "githubcopilot#2": rows, cursor: rows },
      }),
    ),
    {
      2026: {
        "antigravity-local": rows,
        "copilot-local#2": rows,
        "grokbuild-local": rows,
      },
    },
  );
  assert.deepEqual(readSaved(null), {});
});
