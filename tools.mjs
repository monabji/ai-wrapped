// Coding tools whose history is read the same way: find the files, then list what was used.
// A reader returns one entry per request, or per chat where the tool keeps nothing finer:
// { id, time, model, tokens }. Copies of a chat give the same ids.
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { antigravityUsage } from "./antigravity.js";
import { logFiles, readEntries } from "./logs.mjs";
import { querySqlite } from "./sqlite.mjs";
import { wrappedYear } from "./stats.js";
import { unzstd } from "./zstd.js";

const num = (n) => (Number.isFinite(+n) && +n > 0 ? +n : 0);
const sum = (from, ...fields) =>
  fields.reduce((total, field) => total + num(from?.[field]), 0);
// Dates come as text, seconds or milliseconds. SQLite's own text dates are in UTC.
const ms = (time) => {
  if (Number.isFinite(+time)) return +time < 1e11 ? +time * 1000 : +time;
  const text = String(time);
  return Date.parse(
    /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?$/.test(text)
      ? text.replace(" ", "T") + "Z"
      : text,
  );
};
const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null; // being written
  }
};
const json = async (path) => parse(await readFile(path, "utf8"));
const list = (dir) => readdir(dir).catch(() => []);

// ---------- places ----------

const under = (bases, ...path) => bases.map((base) => join(base, ...path));
export const settingsDirs = ({ roots, env }) => [
  ...env("XDG_CONFIG_HOME"),
  ...under(roots, ".config"),
  ...under(roots, "Library", "Application Support"),
  ...under(roots, "AppData", "Roaming"),
];
const dataDirs = ({ roots, env }) => [
  ...env("XDG_DATA_HOME"),
  ...under(roots, ".local", "share"),
  ...under(roots, "Library", "Application Support"),
  ...under(roots, "AppData", "Roaming"),
  ...under(roots, "AppData", "Local"),
];
// VS Code and every editor built on it, on this computer or used through a remote connection.
async function editors(places) {
  const users = [];
  for (const base of settingsDirs(places))
    for (const name of await list(base)) users.push(join(base, name, "User"));
  for (const root of places.roots)
    for (const name of await list(root))
      if (/^\.[\w-]+-server(-insiders)?$/.test(name))
        users.push(join(root, name, "data", "User"));
  return users;
}
const tasks = async (places, extension) =>
  under(await editors(places), "globalStorage", extension, "tasks");

// ---------- readers ----------

const logs = (markers, entryUsage) => async (path) => {
  const found = [];
  await readEntries(path, markers, (entry) => {
    const usage = entryUsage(entry, path);
    if (usage) found.push(usage);
  });
  return found;
};
// The columns of every table, in one query: without Node's own SQLite each one starts a program.
// Search indexes are left out, because some versions of Node cannot open them.
async function schema(file) {
  const tables = {};
  for (const { name, field } of await querySqlite(
    file,
    `SELECT t.name AS name, c.name AS field FROM sqlite_master t, pragma_table_info(t.name) c
     WHERE t.type = 'table' AND t.sql NOT LIKE 'CREATE VIRTUAL%'`,
  ))
    (tables[name] ??= []).push(field);
  return tables;
}
// Only the named columns leave the database. Older versions of a tool may lack some of them.
// Binary ones are read as hex, which is all the sqlite3 command can print.
async function table(file, name, columns) {
  const known = (await schema(file))[name] ?? [];
  const has = columns.filter((column) =>
    known.includes(column.replace(/^hex\((.+)\)$/, "$1")),
  );
  return has.length ? querySqlite(file, `SELECT ${has} FROM ${name}`) : [];
}
const bytes = (hex) => Buffer.from(hex ?? "", "hex");

const pathParts = (path) => path.split(/[\\/]/);

// Pi, and OpenClaw, which is built from it.
function piEntry({ type, id, timestamp, message }) {
  if (
    type !== "message" ||
    message?.role !== "assistant" ||
    // OpenClaw's own notices, and turns that Codex has logged itself.
    /^(delivery-mirror|gateway-injected)$/.test(message.model) ||
    message.idempotencyKey?.startsWith?.("codex-app-server:")
  )
    return;
  const time = ms(message.timestamp ?? timestamp);
  return {
    id: `${id}:${time}`,
    time,
    model: message.model,
    tokens: sum(message.usage, "input", "output", "cacheRead", "cacheWrite"),
  };
}
async function openclaw(path) {
  if (!path.endsWith(".sqlite")) return logs(['"usage"'], piEntry)(path);
  const events = [];
  for (const row of await table(path, "transcript_events", [
    "event_json",
    "hex(event_zstd)",
  ])) {
    const parts = [];
    if (!row.event_json)
      for await (const part of unzstd([bytes(row["hex(event_zstd)"])]))
        parts.push(part);
    events.push(row.event_json || Buffer.concat(parts).toString("utf8"));
  }
  return events.map((event) => piEntry(parse(event) ?? {})).filter(Boolean);
}

// OpenCode, and Kilo, which is built from it.
async function opencode(path) {
  const fields = `json_extract(data, '$.time.created') AS time,
    json_extract(data, '$.tokens.input') AS input, json_extract(data, '$.tokens.output') AS output,
    json_extract(data, '$.tokens.reasoning') AS reasoning,
    json_extract(data, '$.tokens.cache.read') AS cacheRead, json_extract(data, '$.tokens.cache.write') AS cacheWrite`;
  const day = 86400000;
  const range = `time_created BETWEEN ${+new Date(wrappedYear, 0, 1) - day} AND ${+new Date(wrappedYear + 1, 0, 1) + day}`;
  const queries = {
    message: `SELECT ${fields}, json_extract(data, '$.modelID') AS model FROM message
      WHERE ${range} AND json_extract(data, '$.role') = 'assistant'`,
    session_message: `SELECT ${fields}, json_extract(data, '$.model.id') AS model FROM session_message
      WHERE ${range} AND type = 'assistant'`,
  };
  const found = [];
  for (const { name } of await querySqlite(
    path,
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  ))
    if (Object.hasOwn(queries, name))
      for (const m of await querySqlite(path, queries[name])) {
        const counts = [
          m.input,
          m.output,
          m.reasoning,
          m.cacheRead,
          m.cacheWrite,
        ];
        found.push({
          // Migrated messages are in both tables, and forks copy them.
          id: [m.time, m.model, ...counts.map(num)].join(),
          time: m.time,
          model: m.model,
          tokens: counts.reduce((total, n) => total + num(n), 0),
        });
      }
  return found;
}

// Cline and the extensions built from it list every request of a task among its messages.
const task = (cacheIsInput) => async (path) => {
  const id = basename(dirname(path));
  const found = [];
  let named;
  for (const message of (await json(path)) ?? []) {
    if (message?.say !== "api_req_started") continue;
    const usage = parse(message.text);
    const input = num(usage?.tokensIn);
    const cache = sum(usage, "cacheReads", "cacheWrites");
    const tokens =
      (cacheIsInput ? Math.max(input, cache) : input + cache) +
      num(usage?.tokensOut);
    if (!tokens) continue;
    // Older versions name the model only in the text sent to it.
    named ??=
      (
        await readFile(
          join(dirname(path), "api_conversation_history.json"),
          "utf8",
        ).catch(() => "")
      )
        .match(/<model>[^<]+(?=<\/model>)/g)
        ?.at(-1)
        .slice(7) ?? "";
    found.push({
      id: `${id}:${message.ts}`,
      time: ms(message.ts),
      model: message.modelInfo?.modelId || named,
      tokens,
    });
  }
  return found;
};
async function clineCli(path) {
  const chat = await json(path);
  return (chat?.messages ?? [])
    .filter((m) => m.role === "assistant" && m.metrics)
    .map((m) => ({
      id: `${basename(path)}:${m.id ?? m.ts}`,
      time: ms(m.ts),
      model: m.modelInfo?.id,
      tokens:
        Math.max(
          num(m.metrics.inputTokens),
          sum(m.metrics, "cacheReadTokens", "cacheWriteTokens"),
        ) + num(m.metrics.outputTokens),
    }));
}

const copilotTokens = (usage) =>
  Math.max(
    num(usage?.inputTokens),
    sum(usage, "cacheReadTokens", "cacheWriteTokens"),
  ) + num(usage?.outputTokens);
// Copilot CLI: one record per request, or in older versions only running totals per model,
// written whenever the chat was closed.
async function copilotLog(path) {
  let chat = basename(dirname(path));
  const requests = [];
  const totals = [];
  await readEntries(
    path,
    ['"session.start"', '"session.usage_record"', '"session.shutdown"'],
    ({ type, id, timestamp, data }) => {
      const time = ms(timestamp);
      if (type === "session.start") chat = data?.sessionId || chat;
      else if (type === "session.usage_record")
        requests.push({
          id,
          time,
          model: data?.usage?.model,
          tokens: copilotTokens(data?.usage),
        });
      else if (type === "session.shutdown")
        for (const [model, { usage } = {}] of Object.entries(
          data?.modelMetrics ?? {},
        ))
          totals.push({ time, model, tokens: copilotTokens(usage) });
    },
  );
  const first = Math.min(...requests.map((r) => r.time));
  const before = new Map();
  for (const { time, model, tokens } of totals) {
    const more = tokens - (before.get(model) ?? 0);
    if (more <= 0 || time >= first) continue;
    before.set(model, tokens);
    requests.push({ id: `${time}:${model}`, time, model, tokens: more });
  }
  return requests.map((r) => ({ ...r, id: `${chat}:${r.id}`, chat }));
}
const copilotDatabase = async (path) =>
  (
    await table(path, "assistant_usage_events", [
      "id",
      "session_id",
      "created_at",
      "model",
      "input_tokens",
      "output_tokens",
      "cache_read_tokens",
      "cache_write_tokens",
    ])
  ).map((row) => ({
    id: `${row.session_id}:${row.id}`,
    chat: row.session_id,
    time: ms(row.created_at),
    model: row.model,
    tokens: copilotTokens({
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      cacheReadTokens: row.cache_read_tokens,
      cacheWriteTokens: row.cache_write_tokens,
    }),
  }));
// Copilot Chat in VS Code: a list of changes to one object, or in older versions the object.
async function copilotChat(path) {
  let requests = [];
  if (path.endsWith(".json")) requests = (await json(path))?.requests ?? [];
  else
    await readEntries(
      path,
      ['"kind"'],
      ({ kind, k: keys, v: value, i: at }) => {
        if (kind === 0) requests = value?.requests ?? [];
        else if (keys?.[0] !== "requests") return;
        else if (kind === 2 && keys.length === 1)
          requests.splice(at ?? requests.length, Infinity, ...(value ?? []));
        else if (kind === 1 && keys.length === 1) requests = value ?? [];
        else if (kind === 1 && keys.length === 2) requests[keys[1]] = value;
        else if (kind === 1 && keys.length === 3 && requests[keys[1]])
          requests[keys[1]][keys[2]] = value;
      },
    );
  const chat = basename(path).replace(/\.jsonl?$/, "");
  return requests.filter(Boolean).flatMap((request) => {
    const meta = request.result?.metadata;
    const model = request.modelId?.match?.(/^copilot\/(.+)/)?.[1];
    if (!meta?.resolvedModel && !model) return []; // another provider's extension
    return {
      id: `${chat}:${request.timestamp}`,
      time: ms(request.timestamp),
      model: meta?.resolvedModel || model,
      tokens:
        num(request.promptTokens ?? meta?.promptTokens) +
        num(request.completionTokens ?? meta?.outputTokens),
    };
  });
}
// Copilot CLI writes a chat to a log and to a database. The fuller of the two counts.
function fullerCopies(files) {
  const chats = new Map();
  for (const found of files) {
    const own = new Map();
    for (const usage of found) {
      const chat = usage.chat ?? usage.id;
      own.set(chat, [...(own.get(chat) ?? []), usage]);
    }
    const total = (list) => list.reduce((n, usage) => n + usage.tokens, 0);
    for (const [chat, list] of own)
      if (total(list) > total(chats.get(chat) ?? [])) chats.set(chat, list);
  }
  return [...chats.values()];
}

async function amp(path) {
  const thread = await json(path);
  const id = thread?.id ?? basename(path);
  const usage = (key, { model, timestamp }, counts, time) => ({
    id: `${id}:${key}`,
    time: ms(timestamp) || time,
    model,
    tokens: sum(
      counts,
      "input",
      "output",
      "inputTokens",
      "outputTokens",
      "cacheReadInputTokens",
      "cacheCreationInputTokens",
    ),
  });
  const ledger = (thread?.usageLedger?.events ?? []).map((event, i) =>
    usage(event.id ?? i, event, event.tokens, thread.created),
  );
  const messages = (thread?.messages ?? [])
    .filter((m) => m.usage)
    .map((m, i) =>
      usage(
        "m" + (m.messageId ?? i),
        m.usage,
        m.usage,
        // Messages without a time follow the start of the thread.
        thread.created + num(m.messageId) * 1000,
      ),
    );
  const total = (list) => list.reduce((n, u) => n + u.tokens, 0);
  return total(messages) > total(ledger) ? messages : ledger;
}

// Kimi CLI, and Kimi Code, which replaced it.
async function kimi(path) {
  const parts = pathParts(path);
  const home = path.slice(0, path.lastIndexOf("sessions"));
  let configured;
  for (const name of ["config.toml", "config.json"])
    configured ??= (await readFile(home + name, "utf8").catch(() => "")).match(
      /(?:^|[{,\s])"?(?:default_)?model"?\s*[=:]\s*"([^"]+)"/m,
    )?.[1];
  return logs(['"token_usage"', '"usage.record"'], (entry) => {
    const old = entry.message?.payload;
    // Running totals of the whole chat are written as well.
    if (!old?.token_usage && entry.usageScope !== "turn") return;
    const time = ms(entry.time ?? entry.timestamp);
    return {
      id: old?.message_id ?? `${parts.slice(-4).join("/")}:${time}`,
      time,
      model: (entry.model ?? configured ?? "kimi-for-coding").replace(
        /^kimi-code\//,
        "",
      ),
      tokens: old
        ? sum(
            old.token_usage,
            "input_other",
            "output",
            "input_cache_read",
            "input_cache_creation",
          )
        : sum(
            entry.usage,
            "inputOther",
            "output",
            "inputCacheRead",
            "inputCacheCreation",
          ),
    };
  })(path);
}

const qwen = ({ type, uuid, sessionId, timestamp, model, usageMetadata: u }) =>
  type === "assistant" &&
  u && {
    id: uuid ?? `${sessionId}:${timestamp}`,
    time: ms(timestamp),
    model,
    // Whether thinking is part of the output depends on the provider. The total knows.
    tokens:
      num(u.totalTokenCount) ||
      sum(u, "promptTokenCount", "candidatesTokenCount"),
  };

const muse = ({ id, recorded_at, payload }) =>
  /^(model|automated_review)_completed$/.test(payload?.event?.kind) && {
    id: payload.source_run_record_id ?? id,
    time: Math.floor(recorded_at / 1000), // microseconds
    model: payload.event.model?.model_id ?? payload.event.model,
    tokens: sum(payload.event.usage, "input_tokens", "output_tokens"),
  };

// The tools below keep one total per chat, which counts on the day it started.
async function droid(path) {
  const chat = await json(path);
  return [
    {
      id: basename(path),
      time:
        ms(chat?.providerLockTimestamp) ||
        Math.floor((await stat(path)).mtimeMs),
      model: String(chat?.model ?? "")
        .replace(/^custom:/, "")
        .replace(/\[[^\]]*\].*$/, "")
        .replace(/-+$/, ""),
      tokens: sum(
        chat?.tokenUsage,
        "inputTokens",
        "outputTokens",
        "cacheReadTokens",
        "cacheCreationTokens",
        "thinkingTokens",
      ),
    },
  ];
}
const goose = async (path) =>
  (
    await table(path, "sessions", [
      "id",
      "created_at",
      "model_config_json",
      "total_tokens",
      "input_tokens",
      "output_tokens",
      "accumulated_total_tokens",
      "accumulated_input_tokens",
      "accumulated_output_tokens",
    ])
  ).map((row) => ({
    id: `${row.id}:${row.created_at}`,
    time: ms(row.created_at),
    model: parse(row.model_config_json)?.model_name,
    tokens:
      Math.max(
        num(row.accumulated_total_tokens),
        sum(row, "accumulated_input_tokens", "accumulated_output_tokens"),
      ) ||
      Math.max(
        num(row.total_tokens),
        sum(row, "input_tokens", "output_tokens"),
      ),
  }));
const hermes = async (path) =>
  (
    await table(path, "sessions", [
      "id",
      "started_at",
      "model",
      "input_tokens",
      "output_tokens",
      "cache_read_tokens",
      "cache_write_tokens",
      "api_call_count",
    ])
  ).map((row) => ({
    id: row.id,
    time: ms(row.started_at),
    model: row.model,
    tokens: sum(
      row,
      "input_tokens",
      "output_tokens",
      "cache_read_tokens",
      "cache_write_tokens",
    ),
    requests: num(row.api_call_count) || 1,
  }));
async function zed(path) {
  const found = [];
  for (const row of await table(path, "threads", [
    "id",
    "created_at",
    "updated_at",
    "data_type",
    "hex(data)",
  ])) {
    const data = bytes(row["hex(data)"]);
    const parts = [];
    for await (const part of row.data_type === "zstd" ? unzstd([data]) : [data])
      parts.push(part);
    const thread = parse(Buffer.concat(parts).toString("utf8"));
    if (!thread || thread.imported) continue; // shared by someone else
    const tokens = (usage) =>
      sum(
        usage,
        "input_tokens",
        "output_tokens",
        "cache_read_input_tokens",
        "cache_creation_input_tokens",
      );
    found.push({
      id: row.id,
      time: ms(row.created_at ?? row.updated_at),
      model: thread.model?.model,
      tokens: Math.max(
        tokens(thread.cumulative_token_usage),
        Object.values(thread.request_token_usage ?? {}).reduce(
          (total, usage) => total + tokens(usage),
          0,
        ),
      ),
    });
  }
  return found;
}

async function antigravity(path) {
  if (path.endsWith(".pb")) return [];
  const known = await schema(path);
  const parts = Object.entries({
    steps: ["idx", "metadata"],
    gen_metadata: ["idx", "data"],
    trajectory_metadata_blob: ["0", "data"],
  }).filter(([name]) => known[name]);
  if (!parts.length) return [];
  const rows = await querySqlite(
    path,
    parts
      .map(
        ([name, [idx, data]]) =>
          `SELECT '${name}' AS part, ${idx} AS idx, hex(${data}) AS data FROM ${name}`,
      )
      .join(" UNION ALL "),
  );
  const of = (name) =>
    rows
      .filter((row) => row.part === name)
      .map(({ idx, data }) => ({ idx, data: bytes(data) }));
  return antigravityUsage(
    basename(path, ".db"),
    of("steps"),
    of("gen_metadata"),
    of("trajectory_metadata_blob")[0]?.data,
  );
}

// ---------- tools ----------

// `files` finds the files, `read` lists what one of them holds, and `choose` picks between
// files that hold the same.
export const tools = {
  "opencode-local": {
    files: async (at) =>
      logFiles(
        [...at.env("OPENCODE_DATA_DIR"), ...under(dataDirs(at), "opencode")],
        /^opencode[\w.-]*\.db$/,
        0,
      ),
    read: opencode,
  },
  "antigravity-local": {
    async files(at) {
      const homes = [
        ...at.env("ANTIGRAVITY_DATA_DIR"),
        ...under(settingsDirs(at), "antigravity"),
        ...at.antigravity,
      ];
      for (const gemini of under(at.roots, ".gemini"))
        for (const name of await list(gemini))
          if (name.startsWith("antigravity")) homes.push(join(gemini, name));
      const files = await logFiles(
        under(homes, "conversations"),
        /\.(db|pb)$/,
        0,
      );
      const names = new Set(files.map((path) => basename(path)));
      const old = files.filter(
        (path) =>
          path.endsWith(".pb") && !names.has(basename(path, ".pb") + ".db"),
      );
      if (old.length)
        at.notes.push(
          `${old.length} older Antigravity ${old.length === 1 ? "chat is" : "chats are"} stored in a format only Antigravity can read, so ${old.length === 1 ? "it was" : "they were"} not counted.`,
        );
      return files;
    },
    read: antigravity,
  },
  "copilot-local": {
    async files(at) {
      const homes = [...at.env("COPILOT_HOME"), ...under(at.roots, ".copilot")];
      const chats = [];
      for (const user of await editors(at)) {
        chats.push(join(user, "globalStorage", "emptyWindowChatSessions"));
        const workspaces = join(user, "workspaceStorage");
        for (const name of await list(workspaces))
          chats.push(join(workspaces, name, "chatSessions"));
      }
      return [
        ...(await logFiles(
          under(homes, "session-state"),
          /^events\.jsonl$/,
          1,
        )),
        ...(await logFiles(homes, /^session-store\.db$/, 0)),
        ...(await logFiles(chats, /\.jsonl?$/, 0)),
      ];
    },
    read: (path) =>
      path.endsWith("events.jsonl")
        ? copilotLog(path)
        : path.endsWith(".db")
          ? copilotDatabase(path)
          : copilotChat(path),
    choose: fullerCopies,
  },
  "cline-local": {
    async files(at) {
      const data = [
        ...at.env("CLINE_DATA_DIR"),
        ...under(
          [...at.env("CLINE_DIR"), ...under(at.roots, ".cline")],
          "data",
        ),
      ];
      return [
        ...(await logFiles(
          [
            ...(await tasks(at, "saoudrizwan.claude-dev")),
            ...under(data, "tasks"),
          ],
          /^ui_messages\.json$/,
          1,
        )),
        ...(await logFiles(under(data, "sessions"), /\.messages\.json$/)),
      ];
    },
    read: (path) =>
      path.endsWith(".messages.json") ? clineCli(path) : task(false)(path),
  },
  "roocode-local": {
    files: async (at) =>
      logFiles(
        await tasks(at, "rooveterinaryinc.roo-cline"),
        /^ui_messages\.json$/,
        1,
      ),
    read: task(true),
  },
  "kilocode-local": {
    files: async (at) => [
      ...(await logFiles(
        await tasks(at, "kilocode.kilo-code"),
        /^ui_messages\.json$/,
        1,
      )),
      ...(await logFiles(under(dataDirs(at), "kilo"), /^kilo[\w.-]*\.db$/, 0)),
    ],
    read: (path) => (path.endsWith(".db") ? opencode(path) : task(true)(path)),
  },
  "amp-local": {
    files: (at) =>
      logFiles(under(dataDirs(at), "amp", "threads"), /^T-.*\.json$/),
    read: amp,
  },
  "droid-local": {
    files: (at) =>
      logFiles(under(at.roots, ".factory", "sessions"), /\.settings\.json$/),
    read: droid,
  },
  "goose-local": {
    files: (at) =>
      logFiles(
        [
          ...under(at.env("GOOSE_PATH_ROOT"), "data", "sessions"),
          ...[
            ["goose"],
            ["Block", "goose"],
            ["Block", "goose", "data"],
          ].flatMap((path) => under(dataDirs(at), ...path, "sessions")),
        ],
        /^sessions\.db$/,
        0,
      ),
    read: goose,
  },
  "kimi-local": {
    files: (at) =>
      logFiles(
        under(
          [
            ...at.env("KIMI_SHARE_DIR"),
            ...at.env("KIMI_CODE_HOME"),
            ...under(at.roots, ".kimi"),
            ...under(at.roots, ".kimi-code"),
          ],
          "sessions",
        ),
        /^wire\.jsonl$/,
      ),
    read: kimi,
  },
  "qwen-local": {
    files: (at) => logFiles(under(at.roots, ".qwen", "projects"), /\.jsonl$/),
    read: logs(['"usageMetadata"'], qwen),
  },
  "pi-local": {
    files: (at) =>
      logFiles(
        [
          ...at.env("PI_CODING_AGENT_SESSION_DIR"),
          ...under(
            [
              ...at.env("PI_CODING_AGENT_DIR"),
              ...under(at.roots, ".pi", "agent"),
              ...under(at.roots, ".omp", "agent"),
            ],
            "sessions",
          ),
        ],
        /\.jsonl$/,
      ),
    read: logs(['"usage"'], piEntry),
  },
  "openclaw-local": {
    files: async (at) =>
      (
        await logFiles(
          under(openclawHomes(at), "agents"),
          /(\.jsonl(\.(deleted|reset)\.[^.]+)?(\.zst)?|^openclaw-agent\.sqlite)$/,
          2,
        )
      ).filter((path) => !/\.checkpoint\./.test(basename(path))),
    read: openclaw,
  },
  "hermes-local": {
    files: (at) =>
      logFiles(
        [...at.env("HERMES_HOME"), ...under(at.roots, ".hermes")],
        /^state\.db$/,
        2, // profiles have their own
      ),
    read: hermes,
  },
  "zed-local": {
    files: (at) =>
      logFiles(
        [
          ...under(dataDirs(at), "zed", "threads"),
          ...under(dataDirs(at), "Zed", "threads"),
        ],
        /^threads\.db$/,
        0,
      ),
    read: zed,
  },
  "muse-local": {
    files: (at) =>
      logFiles(
        [
          ...under(at.env("MUSE_HOME"), "sessions"),
          ...under(dataDirs(at), "muse", "sessions"),
        ],
        /^session\.jsonl$/,
      ),
    read: logs(['"model_completed"', '"automated_review_completed"'], muse),
  },
};

const openclawHomes = ({ roots, env }) => [
  ...env("OPENCLAW_STATE_DIR"),
  ...[".openclaw", ".clawdbot", ".moltbot", ".moldbot"].flatMap((name) =>
    under(roots, name),
  ),
];
// OpenClaw can run Codex, which then logs into a folder of its own.
export async function openclawCodexHomes(roots) {
  const homes = [];
  for (const agents of under(openclawHomes({ roots, env: () => [] }), "agents"))
    for (const name of await list(agents))
      homes.push(join(agents, name, "agent", "codex-home"));
  return homes;
}
