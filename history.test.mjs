import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { missingCodexDays } from "./codex-account.mjs";
import { decodeHandoff } from "./handoff.js";
import { analyze } from "./stats.js";

const dates = [];
for (let t = Date.UTC(2026, 0, 1); t <= Date.UTC(2026, 11, 24); t += 86400000)
  dates.push(new Date(t).toISOString().slice(0, 10));
const lines = (entries) => entries.map((e) => JSON.stringify(e)).join("\n");
const recent = dates.slice(-30);
const transcripts = lines(
  recent.map((date) => ({
    type: "assistant",
    timestamp: date + "T12:00:00Z",
    requestId: date,
    message: { id: date, model: "claude-x", usage: { input_tokens: 500 } },
  })),
);
// Five prompts a day, all year.
const prompts = lines(
  dates.flatMap((date) =>
    [0, 1, 2, 3, 4].map((n) => ({
      display: "private prompt",
      timestamp: Date.parse(date + "T12:00:00Z") + n,
      sessionId: "s",
    })),
  ),
);

async function connect(home, tools, env = {}) {
  const child = spawn(
    process.execPath,
    ["connect.mjs", "http://localhost:1234", ...tools],
    {
      env: {
        PATH: process.env.PATH,
        HOME: home,
        USERPROFILE: home,
        TZ: "UTC",
        SSH_CONNECTION: "x",
        ...env,
      },
    },
  );
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (out += chunk));
  await new Promise((resolve) => child.on("close", resolve));
  const link = out.match(/http:\/\/localhost:1234\/\S+/)?.[0];
  assert.ok(link, out);
  return { out, data: await decodeHandoff(new URL(link).hash) };
}
async function withHome(files, work) {
  const home = await mkdtemp(join(tmpdir(), "history-"));
  try {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(join(home, path, ".."), { recursive: true });
      await writeFile(join(home, path), text);
    }
    await work(home);
  } finally {
    await rm(home, { recursive: true });
  }
}

test("the command recovers a full Claude year from 30 days of transcripts", () =>
  withHome(
    {
      ".claude/projects/p/s.jsonl": transcripts,
      ".claude/history.jsonl": prompts,
      ".claude-copy/history.jsonl": prompts, // a copied folder adds nothing
    },
    async (home) => {
      const { out, data } = await connect(home, ["claude"]);
      const s = analyze(data, 2026);
      assert.equal(s.streak, dates.length);
      assert.equal(s.active, dates.length);
      // Prompts prove a day was active. They say nothing about its tokens.
      assert.equal(s.tokens, 30 * 500);
      assert.deepEqual(s.topModels, [["claude-x", 30 * 500]]);
      assert.equal(s.modelCount, 1);
      assert.match(
        out,
        /Logs for 328 of these days were deleted, but a record of the prompts/,
      );
      assert.doesNotMatch(JSON.stringify(data), /private/);
    },
  ));

test("saved totals win over the prompt history, and saved activity adds days", () =>
  withHome(
    {
      ".claude/projects/p/s.jsonl": transcripts,
      ".claude/stats-cache.json": JSON.stringify({
        dailyModelTokens: [
          { date: "2026-01-01", tokensByModel: { "claude-old": 70 } },
        ],
        dailyActivity: ["2026-01-01", "2026-01-02", "2026-01-04"].map(
          (date) => ({ date, messageCount: 20 }),
        ),
      }),
      ".claude/history.jsonl": lines([
        { timestamp: Date.parse("2026-01-01T12:00:00Z"), sessionId: "s" },
        { timestamp: Date.parse("2026-01-03T12:00:00Z"), sessionId: "s" },
        { timestamp: Date.parse("2026-01-03T13:00:00Z"), sessionId: "s" },
      ]),
    },
    async (home) => {
      const { data } = await connect(home, ["claude"]);
      assert.deepEqual(
        data["claude-local"]
          .slice(0, 4)
          .map((r) => [r.date, r.tokens, r.requests]),
        [
          ["2026-01-01", 70, 0],
          ["2026-01-02", 0, 1],
          ["2026-01-03", 0, 2],
          ["2026-01-04", 0, 1],
        ],
      );
      assert.equal(analyze(data, 2026).modelCount, 2);
    },
  ));

test("gemini: the prompt log fills deleted sessions", () =>
  withHome(
    {
      ".gemini/tmp/a/chats/session-1.json": JSON.stringify({
        messages: recent.map((date) => ({
          type: "gemini",
          id: date,
          timestamp: date + "T12:00:00Z",
          model: "gemini-x",
          tokens: { total: 300 },
        })),
      }),
      ".gemini/tmp/a/logs.json": JSON.stringify(
        dates.map((date, messageId) => ({
          sessionId: "s",
          messageId,
          type: "user",
          message: "private prompt",
          timestamp: date + "T12:00:00.000Z",
        })),
      ),
    },
    async (home) => {
      const { data } = await connect(home, ["gemini"]);
      const s = analyze(data, 2026);
      assert.deepEqual([s.streak, s.tokens], [dates.length, 300 * 30]);
    },
  ));

test("codex account totals add only what local logs lack", () => {
  const known = new Map([
    ["2026-05-10", 900], // mostly another account, which must not hide the next day
    ["2026-05-11", 100],
  ]);
  assert.deepEqual(
    missingCodexDays(
      known,
      new Map([
        ["2026-02-01", 900],
        ["2026-05-10", 60],
        ["2026-05-11", 160],
      ]),
    ),
    [
      ["2026-02-01", 900],
      ["2026-05-11", 60],
    ],
  );
});

test(
  "codex: reads the account through the installed CLI, and works without it",
  { skip: process.platform === "win32" },
  () =>
    withHome(
      {
        ".codex/auth.json": "{}",
        ".codex-copy/auth.json": "{}",
        "bin/codex": `#!${process.execPath}
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method } = JSON.parse(line);
  if (method === "initialize") console.log(JSON.stringify({ id, result: {} }));
  if (method === "account/usage/read")
    console.log(JSON.stringify({ id, result: { dailyUsageBuckets: [
      { startDate: "2026-03-01", tokens: 10 }, { startDate: "2026-03-02", tokens: 20 }] } }));
});`,
      },
      async (home) => {
        const bin = join(home, "bin");
        await chmod(join(bin, "codex"), 0o755);
        const { data } = await connect(home, ["codex"], {
          PATH: bin + delimiter + process.env.PATH,
        });
        assert.deepEqual(
          data["codex-local"].map((r) => [r.date, r.tokens, r.model]),
          [
            ["2026-03-01", 10, "unknown"],
            ["2026-03-02", 20, "unknown"],
          ],
        );
        // The desktop app alone puts nothing on the PATH.
        await mkdir(join(home, ".codex/plugins/.plugin-appserver"), {
          recursive: true,
        });
        await rename(
          join(bin, "codex"),
          join(home, ".codex/plugins/.plugin-appserver/codex"),
        );
        const app = await connect(home, ["codex"], { PATH: "/nonexistent" });
        assert.deepEqual(app.data, data);
        await assert.rejects(
          connect(home, ["codex"], { TOKENFLEX_CODEX_BIN: "/nonexistent" }),
          /Codex did not return your account's totals/,
        );
      },
    ),
);
