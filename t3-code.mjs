// T3 Code runs Codex, Claude Code and others itself. Its settings name account folders that are
// not in the usual place, and it remembers the usage of logs that were deleted since.
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { querySqlite } from "./sqlite.mjs";

const list = (dir) => readdir(dir).catch(() => []);
async function json(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null; // missing or being written
  }
}
const stateDirs = (roots) =>
  [
    ...(process.env.T3CODE_HOME ? [process.env.T3CODE_HOME] : []),
    ...roots.map((root) => join(root, ".t3")),
  ].flatMap((base) => [join(base, "userdata"), join(base, "dev")]);

// Account folders per tool, folders with extra Codex usage, and the Codex programs T3 Code uses.
// `homes` and `env` are the home folders and variables it sets for some accounts.
export async function t3Folders(roots) {
  const found = {
    codex: [],
    claude: [],
    grok: [],
    vibe: [],
    antigravity: [],
    samples: [],
    programs: [],
    homes: [],
    env: [],
  };
  for (const state of stateDirs(roots)) {
    const settings = await json(join(state, "settings.json"));
    const instances = [
      ...Object.values(settings?.providerInstances ?? {}),
      // Older versions had one entry per tool.
      ...Object.entries(settings?.providers ?? {}).map(([driver, config]) => ({
        driver,
        config,
      })),
    ];
    for (const instance of instances) {
      const text = (value) =>
        typeof value === "string"
          ? value.trim().replace(/^~(?=$|[\\/])/, homedir())
          : "";
      const config = instance?.config ?? {};
      const env = {};
      for (const { name, value } of Array.isArray(instance?.environment)
        ? instance.environment
        : [])
        env[name] = text(value);
      const home = text(config.homePath);
      if (instance?.driver === "codex") {
        found.codex.push(home, text(config.shadowHomePath));
        found.programs.push(text(config.binaryPath));
      }
      // The Claude path was the user's home folder in older versions.
      if (instance?.driver === "claudeAgent" && home)
        found.claude.push(home, join(home, ".claude"));
      found.codex.push(env.CODEX_HOME);
      found.claude.push(env.CLAUDE_CONFIG_DIR);
      found.grok.push(env.GROK_HOME);
      found.vibe.push(env.VIBE_HOME);
      found.env.push(env);
      found.homes.push(env.HOME);
      if (env.HOME)
        for (const tool of ["codex", "claude", "grok", "vibe"])
          found[tool].push(join(env.HOME, "." + tool));
    }
    // Further Codex accounts sign in here and share the main folder's logs.
    const accounts = join(state, "providers", "codex");
    for (const name of await list(accounts))
      found.codex.push(join(accounts, name, "shadow"));
    const antigravity = join(state, "providers", "antigravity");
    for (const name of await list(antigravity))
      for (const kind of ["antigravity-acp", "antigravity-cli"])
        found.antigravity.push(join(antigravity, name, kind));
    const samples = join(state, "usage", "codex-samples");
    for (const name of await list(samples))
      found.samples.push(join(samples, name));
  }
  for (const key of Object.keys(found))
    found[key] = [...new Set(found[key].filter(Boolean))];
  return found;
}

// Usage T3 Code read from one tool's logs, by file, including files that are gone by now.
export async function t3History(roots, provider) {
  const files = new Map();
  for (const state of stateDirs(roots)) {
    const version = (name) =>
      Number(name.match(/^usage-scan-cache-v(\d+)\.json$/)?.[1] ?? 0);
    const newest = (await list(state))
      .filter(version)
      .sort((a, b) => version(b) - version(a))[0];
    if (!newest) continue;
    for (const name of [newest, newest + ".changes"]) {
      const cache = await json(join(state, name));
      if (!Array.isArray(cache?.models) || !Array.isArray(cache.sessions))
        continue;
      for (const [path, file] of Object.entries(cache.files ?? {})) {
        if (file?.p !== provider) continue;
        const records = [];
        for (const r of [file.r, file.t].flatMap((part) =>
          Array.isArray(part) ? part : [],
        )) {
          // Uncached input, cached input, cache writes and output.
          const parts = Array.isArray(r) ? r.slice(3, 7) : [];
          const tokens = parts.reduce((a, b) => a + b, 0);
          if (!Number.isFinite(r?.[0]) || !(tokens > 0)) continue;
          records.push({
            time: r[0],
            model: cache.models[r[1]],
            session: cache.sessions[r[2]] ?? "",
            tokens,
            key: typeof r[8] === "string" ? r[8] : null,
          });
        }
        files.set(path, records);
      }
    }
  }
  return files;
}

// When T3 Code sent prompts to one tool. Only the time and an id are read.
export async function t3Prompts(roots, driver) {
  const queries = [
    `SELECT run_id AS id, requested_at AS time FROM orchestration_v2_projection_runs
      WHERE provider = '${driver}'`,
    `SELECT m.message_id AS id, m.created_at AS time FROM projection_thread_messages m
      JOIN projection_thread_sessions s ON s.thread_id = m.thread_id
      WHERE m.role = 'user' AND s.provider_name = '${driver}'`,
  ];
  const prompts = [];
  for (const state of stateDirs(roots))
    for (const name of await list(state)) {
      if (!/^state(v\d+)?\.sqlite$/.test(name)) continue;
      for (const sql of queries)
        try {
          prompts.push(...(await querySqlite(join(state, name), sql)));
        } catch {
          // This version of T3 Code has no such table.
        }
    }
  return prompts.map(({ id, time }) => [Date.parse(time), id]);
}
