import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { zstdCompressSync } from "node:zlib";
import { decodeHandoff, encodeHandoff } from "./handoff.js";
import { importFolder } from "./imports.js";
import { localTools, sources } from "./stats.js";

const row = { date: "2026-02-10", model: "a", tokens: 5, requests: 1 };
const claude = (id, tokens) =>
  JSON.stringify({
    type: "assistant",
    timestamp: "2026-02-10T12:00:00Z",
    requestId: id,
    message: { id, model: "claude-x", usage: { input_tokens: tokens } },
  });

test("handoff round-trips and rejects unsafe data", async () => {
  const data = { "claude-local": [{ ...row, timeBands: [5, 0, 0, 0] }] };
  assert.deepEqual(await decodeHandoff(await encodeHandoff(data)), data);
  for (const bad of [
    {},
    { cursor: [row] },
    { "nope-local": [row] },
    { "claude-local": [] },
    { "claude-local": [{ ...row, tokens: "5" }] },
    { "claude-local": [{ ...row, tokens: -1 }] },
    { "claude-local": [{ ...row, date: "2025-02-10" }] },
    { "claude-local": [{ ...row, model: {} }] },
    { "claude-local": [{ ...row, timeBands: [1] }] },
  ])
    await assert.rejects(
      encodeHandoff(bad).then(decodeHandoff),
      /connect link/,
    );
  await assert.rejects(decodeHandoff("#connect=%%%"), /connect link/);
});

test("folder import sorts files by tool and skips broken lines", async () => {
  const file = (name, text, lastModified = Date.UTC(2026, 5)) => ({
    name,
    lastModified,
    text: async () => text,
  });
  const codex = [
    { type: "turn_context", payload: { model: "gpt-x" } },
    {
      type: "event_msg",
      timestamp: "2026-03-01T00:00:00Z",
      payload: {
        type: "token_count",
        info: { last_token_usage: { input_tokens: 7, output_tokens: 1 } },
      },
    },
  ];
  const compressed = Uint8Array.from(
    zstdCompressSync(
      codex
        .map((entry) => JSON.stringify(entry).replace("03-01", "04-01"))
        .join("\n"),
    ),
  );
  const data = await importFolder(
    [
      file("abc.jsonl", '{"usage": broken\nnot json\n' + claude("1", 10)),
      file("old.jsonl", claude("2", 99), Date.UTC(2025, 1)),
      file("rollout-1.jsonl", codex.map(JSON.stringify).join("\n")),
      { ...file("rollout-2.jsonl.zst"), arrayBuffer: async () => compressed },
      file("settings.json", "{}"),
      file(
        "updates.jsonl",
        JSON.stringify({
          timestamp: 1780000000,
          params: {
            update: {
              sessionUpdate: "turn_completed",
              usage: { inputTokens: 6, outputTokens: 1 },
            },
          },
        }),
      ),
      file(
        "meta.json",
        JSON.stringify({
          session_id: "m",
          start_time: "2026-05-01T12:00:00Z",
          stats: { session_prompt_tokens: 4, session_completion_tokens: 2 },
        }),
      ),
    ],
    2026,
  );
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(data).map(([id, rows]) => [id, rows.map((r) => r.tokens)]),
    ),
    {
      "claude-local": [10],
      "codex-local": [8, 8],
      "grok-local": [7],
      "mistral-local": [6],
    },
  );
  await assert.rejects(importFolder([file("a.txt", "")], 2026), /No 2026/);
});

test("folder import adds Claude days whose transcripts are gone", async () => {
  const file = (name, text) => ({
    name,
    lastModified: Date.UTC(2026, 5),
    text: async () => text,
  });
  const stats = {
    dailyModelTokens: [
      { date: "2025-12-31", tokensByModel: { "claude-x": 5 } },
      { date: "2026-01-05", tokensByModel: { "claude-x": 70 } },
      { date: "2026-02-10", tokensByModel: { "claude-x": 999 } },
    ],
  };
  const data = await importFolder(
    [
      file("s.jsonl", claude("1", 10)),
      file("stats-cache.json", JSON.stringify(stats)),
    ],
    2026,
  );
  assert.deepEqual(
    data["claude-local"].map((r) => [r.date, r.tokens]),
    [
      ["2026-01-05", 70],
      ["2026-02-10", 10],
    ],
  );
});

test("connector lists every tool and prints a link without a browser", async () => {
  const home = await mkdtemp(join(tmpdir(), "connect-"));
  try {
    const dir = join(home, ".claude", "projects", "p");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "s.jsonl"), claude("1", 10));
    const child = spawn(
      process.execPath,
      ["connect.mjs", "http://localhost:1234"],
      {
        env: {
          PATH: process.env.PATH,
          HOME: home,
          USERPROFILE: home,
          SSH_CONNECTION: "x",
        },
      },
    );
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    await new Promise((resolve) => child.on("close", resolve));
    const lines = out.split("\n");
    for (const tool of localTools) {
      const name = sources[tool + "-local"][0];
      const line = lines.find((l) => l.startsWith("  " + name.padEnd(18)));
      assert.equal(
        line?.slice(20),
        tool === "claude" ? "10 tokens on 1 day" : "none found",
        name,
      );
    }
    const link = new URL(out.match(/http:\/\/localhost:1234\/\S+/)[0]);
    const data = await decodeHandoff(link.hash);
    assert.equal(data["claude-local"][0].tokens, 10);
  } finally {
    await rm(home, { recursive: true });
  }
});
