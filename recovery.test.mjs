// Usage that used to go missing: compressed logs, T3 Code, desktop apps, Mistral Vibe and Grok.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import zlib from "node:zlib";
import { grokUsage } from "./grok.js";
import { mistralUsage } from "./mistral.js";
import { scanHistory } from "./server.mjs";
import { analyze, keepOlder } from "./stats.js";
import { unzstd } from "./zstd.js";

const home = await mkdtemp(join(tmpdir(), "recovery-"));
process.env.HOME = process.env.USERPROFILE = home;
process.env.TOKENFLEX_CODEX_BIN = join(home, "no-codex");
for (const name of [
  "CODEX_HOME",
  "CLAUDE_CONFIG_DIR",
  "GROK_HOME",
  "VIBE_HOME",
  "T3CODE_HOME",
  "WSL_DISTRO_NAME",
  "XDG_DATA_HOME",
  "OPENCODE_DATA_DIR",
])
  delete process.env[name];
after(() => rm(home, { recursive: true }));
beforeEach(async () => {
  await rm(home, { recursive: true });
  await mkdir(home);
});

const lines = (...entries) => entries.map((e) => JSON.stringify(e)).join("\n");
async function write(files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(home, path, ".."), { recursive: true });
    await writeFile(
      join(home, path),
      typeof content === "string" || Buffer.isBuffer(content)
        ? content
        : JSON.stringify(content),
    );
  }
}
const scan = async (tool) =>
  (await scanHistory(tool + "-local", 2026)).map((r) => [r.date, r.tokens]);

const uuid = (n) => `01a0c06f-aa35-7950-a8f9-${String(n).padStart(12, "0")}`;
const count = (date, input) => ({
  type: "event_msg",
  timestamp: date + "T12:00:00Z",
  payload: {
    type: "token_count",
    info: {
      total_token_usage: { input_tokens: input },
      last_token_usage: { input_tokens: input, output_tokens: 1 },
    },
  },
});
const response = (date, response_id, input_tokens) => ({
  type: "token_usage_record",
  timestamp: date + "T12:00:00Z",
  payload: { response_id, usage: { input_tokens, output_tokens: 1 } },
});
const meta = (id) => ({ type: "session_meta", payload: { id } });
const turn = (id, date, input_tokens) => ({
  type: "assistant",
  timestamp: date + "T12:00:00Z",
  requestId: "r" + id,
  message: { id, model: "claude-x", usage: { input_tokens } },
});

test("compressed logs are read without zstd support in Node or the browser", async () => {
  const text = lines(
    ...Array.from({ length: 90000 }, (_, i) => ({ i, x: i % 7 })),
  );
  const packed = zlib.zstdCompressSync(Buffer.from(text));
  const read = async (bytes) => {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += 65536)
      chunks.push(bytes.subarray(i, i + 65536));
    const parts = [];
    for await (const part of unzstd(chunks)) parts.push(part);
    return Buffer.concat(parts).toString();
  };
  assert.ok(packed.length > 65536 && (await read(packed)) === text);
  // Still being written: keep what is there.
  const half = await read(packed.subarray(0, packed.length / 2));
  assert.ok(half && text.startsWith(half));
});

test("codex: a log that is still being compressed does not stop the others", async () => {
  const log = (n, date) =>
    zlib.zstdCompressSync(Buffer.from(lines(meta(uuid(n)), count(date, 9))));
  await write({
    ".codex/sessions/rollout-a.jsonl.zst": log(1, "2026-09-01"),
    ".codex/sessions/rollout-b.jsonl.zst": log(2, "2026-10-01").subarray(0, 40),
  });
  assert.deepEqual(await scan("codex"), [["2026-09-01", 10]]);
});

test("codex: each response counts once, whichever records it has", async () => {
  await write({
    ".codex/sessions/rollout-a.jsonl": lines(
      meta(uuid(1)),
      count("2026-05-01", 10), // written before responses had records
      response("2026-05-02", "resp_1", 20),
      count("2026-05-02", 20),
      response("2026-05-03", "resp_2", 30), // no count follows
      count("2026-05-04", 40), // no record precedes
    ),
  });
  assert.deepEqual(await scan("codex"), [
    ["2026-05-01", 11],
    ["2026-05-02", 21],
    ["2026-05-03", 31],
    ["2026-05-04", 41],
  ]);
});

test("codex: finds linked history", async () => {
  await write({
    "drive/2026/rollout-a.jsonl": lines(meta(uuid(1)), count("2026-05-01", 9)),
    ".codex/config.toml": "",
  });
  await mkdir(join(home, ".codex/sessions"));
  await symlink(join(home, "drive/2026"), join(home, ".codex/sessions/2026"));
  assert.deepEqual(await scan("codex"), [["2026-05-01", 10]]);
});

test("T3 Code: other account folders, side requests and deleted logs", async () => {
  const record = (date, session, tokens, key) => [
    Date.parse(date + "T12:00:00Z"),
    0,
    session,
    tokens - 3,
    1,
    1,
    1,
    0,
    key,
  ];
  const state = ".t3/userdata/";
  await write({
    [state + "settings.json"]: {
      providerInstances: {
        codex: { driver: "codex" },
        work: { driver: "codex", config: { homePath: "~/work-codex" } },
        claude: {
          driver: "claudeAgent",
          environment: [
            { name: "CLAUDE_CONFIG_DIR", value: join(home, "work-claude") },
          ],
        },
      },
    },
    "work-codex/sessions/rollout-a.jsonl": lines(
      meta(uuid(1)),
      response("2026-05-01", "resp_1", 10),
    ),
    "work-claude/projects/p/s.jsonl": lines(turn("m1", "2026-05-01", 50)),
    [state + "usage/codex-samples/636f/" + uuid(1) + ".jsonl"]: lines(
      meta(uuid(1)),
      response("2026-05-02", "resp_2", 20),
    ),
    [state + "usage-scan-cache-v9.json"]: {
      models: [],
      sessions: [],
      files: {},
    },
    [state + "usage-scan-cache-v21.json"]: {
      models: ["model-x"],
      sessions: [uuid(1), uuid(2)],
      files: {
        // Still on disk, so already counted.
        [`/x/rollout-${uuid(1)}.jsonl`]: {
          p: "codex",
          r: [record("2026-05-01", 0, 11, `["codex","${uuid(1)}","resp_1"]`)],
        },
        [`/x/rollout-${uuid(2)}.jsonl`]: {
          p: "codex",
          r: [record("2026-05-03", 1, 500, `["codex","${uuid(2)}","resp_3"]`)],
          t: [record("2026-05-04", 1, 600, null)],
        },
        "/x/old.jsonl": {
          p: "claude",
          r: [
            record("2026-05-01", 1, 50, "m1:rm1"),
            record("2026-02-01", 1, 700, "m0:rm0"),
            "broken",
          ],
          t: [],
        },
      },
    },
  });
  assert.deepEqual(await scan("codex"), [
    ["2026-05-01", 11],
    ["2026-05-02", 21],
    ["2026-05-03", 500],
    ["2026-05-04", 600],
  ]);
  assert.deepEqual(await scan("claude"), [
    ["2026-02-01", 700],
    ["2026-05-01", 50],
  ]);
});

test("T3 Code and the Claude app show active days whose logs are gone", async () => {
  await write({
    ".claude/projects/p/s.jsonl": lines(turn("m1", "2026-05-01", 50)),
    ".config/Claude/claude-code-sessions/a/b/local_1.json": {
      createdAt: Date.parse("2026-04-01T12:00:00Z"),
      lastActivityAt: Date.parse("2026-04-02T12:00:00Z"),
      title: "private",
    },
    ".config/Claude/local-agent-mode-sessions/a/b/local_2/.claude/projects/p/s.jsonl":
      lines(turn("m2", "2026-05-02", 60)),
    ".t3/userdata/settings.json": {},
  });
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(home, ".t3/userdata/statev2.sqlite"));
  db.exec(`CREATE TABLE orchestration_v2_projection_runs (run_id, provider, requested_at);
    INSERT INTO orchestration_v2_projection_runs VALUES
      ('1', 'claudeAgent', '2026-03-01T12:00:00.000Z'),
      ('2', 'codex', '2026-03-02T12:00:00.000Z');`);
  db.close();
  assert.deepEqual(await scan("claude"), [
    ["2026-03-01", 0],
    ["2026-04-01", 0],
    ["2026-04-02", 0],
    ["2026-05-01", 50],
    ["2026-05-02", 60],
  ]);
  assert.deepEqual(await scan("codex"), [["2026-03-02", 0]]);
});

test("mistral: reads every session format once", async () => {
  const stats = (input, output, steps) => ({
    session_prompt_tokens: input,
    session_completion_tokens: output,
    steps,
  });
  const session = (session_id, date, more) => ({
    session_id,
    start_time: date + "T12:00:00",
    ...more,
  });
  await write({
    ".vibe/logs/session/session_1.json": {
      metadata: session("a", "2026-01-05", {
        stats: stats(90, 10, 3),
        agent_config: { active_model: "devstral" },
      }),
      messages: [{ content: "private" }],
    },
    ".vibe/logs/session/session_2/meta.json": session("b", "2026-02-05", {
      stats: stats(100, 20, 4),
      config: { active_model: "devstral" },
    }),
    // Compacting b carried its totals into c.
    ".vibe/logs/session/session_3/meta.json": session("c", "2026-02-06", {
      parent_session_id: "b",
      stats: stats(130, 30, 6),
    }),
    ".vibe/config.toml": `[session_logging]\nsave_dir = "~/moved"\n`,
    "moved/session_4/meta.json": session("d", "2026-11-05", {
      token_usage: { input_tokens: 7, output_tokens: 2, total_tokens: 9 },
    }),
    "moved/session_5/meta.json": "{",
  });
  const rows = await scanHistory("mistral-local", 2026);
  assert.deepEqual(
    rows.map((r) => [r.date, r.tokens, r.requests, r.model]),
    [
      ["2026-01-05", 100, 3, "devstral"],
      ["2026-02-05", 120, 4, "devstral"],
      ["2026-02-06", 40, 2, "Mistral"],
      ["2026-11-05", 9, 1, "Mistral"],
    ],
  );
  // A forked chat that starts at zero is all new.
  assert.equal(
    mistralUsage([
      session("b", "2026-02-05", { stats: stats(100, 20, 4) }),
      session("e", "2026-02-07", {
        parent_session_id: "b",
        stats: stats(5, 5, 1),
      }),
    ])[1].tokens,
    10,
  );
});

test("grok: counts finished turns per model, and forks only once", async () => {
  const done = (sessionId, date, usage) => ({
    timestamp: Date.parse(date + "T12:00:00Z") / 1000,
    method: "session/update",
    params: {
      sessionId,
      update: { sessionUpdate: "turn_completed", prompt_id: "p" + date, usage },
    },
  });
  const first = {
    inputTokens: 100,
    cachedReadTokens: 80,
    outputTokens: 10,
    reasoningTokens: 5,
    modelUsage: {
      "grok-a": { inputTokens: 90, outputTokens: 9, modelCalls: 4 },
      "grok-b": { inputTokens: 10, outputTokens: 1 },
    },
  };
  await write({
    ".grok/sessions/p/1/updates.jsonl": lines(
      { params: { update: { sessionUpdate: "agent_message_chunk" } } },
      done("1", "2026-06-01", first),
    ),
    ".grok/sessions/p/2/updates.jsonl": lines(
      done("2", "2026-06-01", first),
      done("2", "2026-06-02", {
        inputTokens: 5,
        outputTokens: 2,
        modelCalls: 3,
      }),
    ),
  });
  const rows = await scanHistory("grok-local", 2026);
  assert.deepEqual(
    rows.map((r) => [r.date, r.tokens, r.requests, r.model]),
    [
      ["2026-06-01", 99, 4, "grok-a"],
      ["2026-06-01", 11, 1, "grok-b"],
      ["2026-06-02", 7, 3, "grok"],
    ],
  );
  assert.deepEqual(grokUsage({ params: {} }), []);
});

test("a new scan keeps days whose logs were deleted since the last one", () => {
  const row = (date, tokens) => ({ date, tokens, requests: 1, model: "m" });
  assert.deepEqual(
    keepOlder(
      [row("2026-01-01", 5), row("2026-01-02", 6), row("2026-01-03", 7)],
      [row("2026-01-02", 0), row("2026-01-03", 9)],
    ),
    [row("2026-01-01", 5), row("2026-01-02", 6), row("2026-01-03", 9)],
  );
});

test("usage without a model name is counted but not ranked", () => {
  const row = (model, tokens) => ({
    date: "2026-01-01",
    model,
    tokens,
    requests: 1,
  });
  const s = analyze({ a: [row("unknown", 90), row("m", 10)] }, 2026);
  assert.deepEqual(
    [s.tokens, s.modelCount, s.topModels],
    [100, 1, [["m", 10]]],
  );
  assert.equal(analyze({ a: [row("unknown", 9)] }, 2026).topModels.length, 1);
});
