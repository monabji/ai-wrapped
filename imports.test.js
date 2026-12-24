// All fixtures are synthetic. Run: node --test imports.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { importFiles } from "./imports.js";

const file = (name, content) => ({ name, text: async () => content });
const json = (name, value) => file(name, JSON.stringify(value));
const jsonl = (name, values) =>
  file(name, values.map((v) => JSON.stringify(v)).join("\n"));
const row = (date, tokens, requests, model) => ({
  date,
  tokens,
  requests,
  model,
});
const at = "2025-03-04T12:00:00.000Z";

test("Grok Build CSV: uses total, skips errored rows and other years", async () => {
  const csv = [
    "Date,Kind,Model,Input (w/ Cache Write),Input (w/o Cache Write),Cache Read,Output Tokens,Total Tokens,Cost",
    `${at},Included,auto,1,2,3,4,10,0.1`,
    `${at},Included,auto,0,"1,000",0,0,"1,000",0.1`,
    `${at},"Errored, No Charge",auto,0,0,0,0,0,0`,
    "2024-01-01T00:00:00Z,Included,auto,0,5,0,0,5,0",
  ].join("\n");
  assert.deepEqual(
    await importFiles([file("usage.csv", csv)], "grokbuild-local", 2025),
    [row("2025-03-04", 1010, 2, "auto")],
  );
});

test("OpenAI usage JSON: inherits bucket date, does not double count cached", async () => {
  const data = {
    data: [
      {
        start_time: 1741046400,
        results: [
          {
            model: "m",
            input_tokens: 100,
            input_cached_tokens: 40,
            output_tokens: 20,
            num_model_requests: 3,
          },
        ],
      },
    ],
  };
  assert.deepEqual(await importFiles([json("u.json", data)], "openai", 2025), [
    row("2025-03-04", 120, 3, "m"),
  ]);
});

test("Anthropic usage JSON and API response with usage object", async () => {
  const report = {
    data: [
      {
        starting_at: at,
        results: [
          {
            model: "c",
            uncached_input_tokens: 1,
            cache_read_input_tokens: 2,
            cache_creation: {
              ephemeral_5m_input_tokens: 3,
              ephemeral_1h_input_tokens: 4,
            },
            output_tokens: 5,
          },
        ],
      },
    ],
  };
  assert.deepEqual(
    await importFiles([json("a.json", report)], "anthropic", 2025),
    [row("2025-03-04", 15, 1, "c")],
  );
  const response = {
    created: 1741089600,
    model: "g",
    usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 9 },
  };
  assert.deepEqual(
    await importFiles([jsonl("x.jsonl", [response])], "xai", 2025),
    [row("2025-03-04", 9, 1, "g")],
  );
});

test("Claude Code: de-duplicates across lines and files, tolerates partial tail", async () => {
  const entry = (output) => ({
    type: "assistant",
    timestamp: at,
    requestId: "r",
    message: {
      id: "a",
      model: "c",
      usage: {
        input_tokens: 1,
        cache_read_input_tokens: 2,
        cache_creation_input_tokens: 3,
        output_tokens: output,
      },
    },
  });
  const first = jsonl("a.jsonl", [{ type: "user" }, entry(1), entry(4)]);
  const second = file("b.jsonl", `${JSON.stringify(entry(4))}\n{"type":`);
  assert.deepEqual(await importFiles([first, second], "claude-local", 2025), [
    row("2025-03-04", 10, 1, "c"),
  ]);
});

test("Codex: model from turn context, repeated token counts ignored", async () => {
  const count = (total, last) => ({
    timestamp: at,
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: { total_tokens: total },
        last_token_usage: {
          input_tokens: last - 1,
          cached_input_tokens: 1,
          output_tokens: 1,
          total_tokens: last,
        },
      },
    },
  });
  const log = jsonl("rollout.jsonl", [
    { type: "turn_context", payload: { model: "x" } },
    count(10, 10),
    count(10, 10),
    count(25, 15),
  ]);
  assert.deepEqual(await importFiles([log], "codex-local", 2025), [
    row("2025-03-04", 25, 2, "x"),
  ]);
});

test("OpenCode: message files and session export, de-duplicated", async () => {
  const message = {
    id: "m1",
    role: "assistant",
    modelID: "o",
    time: { created: Date.parse(at) },
    tokens: { input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 5 } },
  };
  const files = [
    json("msg.json", message),
    json("export.json", { info: {}, messages: [{ info: message, parts: [] }] }),
  ];
  assert.deepEqual(await importFiles(files, "opencode-local", "2025"), [
    row("2025-03-04", 15, 1, "o"),
  ]);
});

test("clear errors", async () => {
  await assert.rejects(importFiles([], "other", 2025), /No files/);
  await assert.rejects(
    importFiles([file("a.csv", "a,b\n1,2")], "nope", 2025),
    /Unknown provider/,
  );
  await assert.rejects(
    importFiles([file("a.json", "{")], "other", 2025),
    /"a.json": invalid JSON/,
  );
  await assert.rejects(
    importFiles([file("a.csv", "a,b\n1,2")], "other", 2025),
    /No usage records/,
  );
  await assert.rejects(
    importFiles([file("a.csv", "date,tokens\nnonsense,2")], "other", 2025),
    /invalid date/,
  );
  await assert.rejects(
    importFiles([file("a.csv", "date,tokens\n2024-01-01,2")], "other", 2025),
    /No usage found for 2025/,
  );
});
test("Gemini CLI JSON and JSONL count each response once including cached tokens", async () => {
  const entry = {
    type: "gemini",
    id: "g1",
    model: "gemini-pro",
    timestamp: "2026-04-02T01:00:00Z",
    tokens: { input: 80, cached: 50, output: 20, total: 100 },
  };
  const files = [
    {
      name: "session-a.json",
      text: async () => JSON.stringify({ messages: [entry] }),
    },
    { name: "session-b.jsonl", text: async () => JSON.stringify(entry) },
  ];
  assert.deepEqual(await importFiles(files, "gemini-local", 2026), [
    { date: "2026-04-02", model: "gemini-pro", tokens: 100, requests: 1 },
  ]);
});
test("Antigravity accepts dated usage exports", async () => {
  const rows = await importFiles(
    [
      {
        name: "export.csv",
        text: async () =>
          "date,tokens,requests,model\n2026-12-01,42199,53,Gemini",
      },
    ],
    "antigravity-local",
    2026,
  );
  assert.equal(rows[0].tokens, 42199);
});
