import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { decodeHandoff, encodeHandoff } from "./handoff.js";
import { importFolder } from "./imports.js";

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
  const { data, compressed } = await importFolder(
    [
      file("abc.jsonl", '{"usage": broken\nnot json\n' + claude("1", 10)),
      file("old.jsonl", claude("2", 99), Date.UTC(2025, 1)),
      file("rollout-1.jsonl", codex.map(JSON.stringify).join("\n")),
      file("rollout-2.jsonl.zst", ""),
      file("settings.json", "{}"),
    ],
    2026,
  );
  assert.equal(compressed, 1);
  assert.deepEqual(Object.keys(data).sort(), ["claude-local", "codex-local"]);
  assert.equal(data["claude-local"][0].tokens, 10);
  assert.equal(data["codex-local"][0].tokens, 8);
  await assert.rejects(importFolder([file("a.txt", "")], 2026), /No 2026/);
});

test("connector prints a link when there is no browser", async () => {
  const home = await mkdtemp(join(tmpdir(), "connect-"));
  try {
    const dir = join(home, ".claude", "projects", "p");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "s.jsonl"), claude("1", 10));
    const child = spawn(
      process.execPath,
      ["connect.mjs", "http://localhost:1234", "claude"],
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
    const link = new URL(out.match(/http:\/\/localhost:1234\/\S+/)[0]);
    const data = await decodeHandoff(link.hash);
    assert.equal(data["claude-local"][0].tokens, 10);
  } finally {
    await rm(home, { recursive: true });
  }
});
