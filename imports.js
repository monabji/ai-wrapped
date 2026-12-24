// Browser-side usage file imports. Everything is parsed locally; nothing is sent anywhere.
import Papa from "papaparse";

import { sources } from "./stats.js";
import { unzstd } from "./zstd.js";
import { geminiUsage } from "./gemini.js";
import { grokUsage } from "./grok.js";
import { mistralUsage } from "./mistral.js";
import { cachedClaudeDays } from "./claude-stats.js";
const PROVIDERS = Object.keys(sources);
function collectGemini(entry, seen) {
  const m = geminiUsage(entry);
  if (!m) return false;
  seen.set(
    "gemini:" + m.id,
    record(new Date(m.time).toISOString(), m.tokens, 1, m.model),
  );
  return true;
}
// Field names are compared lowercased with punctuation removed: "Input (w/ Cache Write)" -> "inputwcachewrite".
const DATE_KEYS = [
  "date",
  "timestamp",
  "usagedate",
  "usagedateutc",
  "day",
  "createdat",
  "created",
  "starttime",
  "startingat",
  "starttimeiso",
  "time",
  "datetime",
];
const MODEL_KEYS = [
  "model",
  "modelname",
  "modelid",
  "modelversion",
  "snapshotid",
];
const REQUEST_KEYS = [
  "requests",
  "nummodelrequests",
  "nrequests",
  "requestcount",
  "numrequests",
];
const TOTAL_KEYS = ["totaltokens", "tokens", "tokensused"];
// Each group holds alternative names for one quantity; groups are added together.
// OpenAI-style "cached tokens" are deliberately absent: they are already part of the input count.
const PART_KEYS = [
  [
    "inputtokens",
    "prompttokens",
    "ncontexttokenstotal",
    "uncachedinputtokens",
    "usageinputtokensnocache",
    "inputwocachewrite",
  ],
  [
    "outputtokens",
    "completiontokens",
    "ngeneratedtokenstotal",
    "usageoutputtokens",
  ],
  ["inputwcachewrite"],
  ["cacheread", "cachereadinputtokens", "usageinputtokenscacheread"],
  ["cachecreationinputtokens", "cachewrite", "cachewritetokens"],
  ["ephemeral5minputtokens", "usageinputtokenscachewrite5m"],
  ["ephemeral1hinputtokens", "usageinputtokenscachewrite1h"],
];

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function normalizeKeys(object) {
  const out = {};
  for (const [key, value] of Object.entries(object))
    out[key.toLowerCase().replace(/[^a-z0-9]/g, "")] = value;
  return out;
}

function pick(fields, keys) {
  for (const key of keys) {
    const value = fields[key];
    if (
      value !== undefined &&
      value !== null &&
      value !== "" &&
      typeof value !== "object"
    )
      return value;
  }
  return undefined;
}

function number(value, label) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim().replace(/,/g, "");
  if (text === "" || text === "-" || text.toLowerCase() === "n/a")
    return undefined;
  const result = Number(text);
  if (!Number.isFinite(result) || result < 0)
    throw new Error(`invalid ${label} value "${value}"`);
  return result;
}

// Timestamps with a time zone (and Unix times) are bucketed by UTC day.
function toDate(value) {
  let date;
  if (
    typeof value === "number" ||
    /^\d{9,}(\.\d+)?$/.test(String(value).trim())
  ) {
    const n = Number(value);
    date = new Date(n < 1e11 ? n * 1000 : n);
  } else {
    const text = String(value ?? "").trim();
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const zoned = /(Z|[+-]\d{2}:?\d{2}|\b(UTC|GMT))$/i.test(text);
    if (iso) {
      const check = new Date(`${iso[0]}T00:00:00Z`);
      if (
        Number.isNaN(check.getTime()) ||
        check.toISOString().slice(0, 10) !== iso[0]
      )
        throw new Error(`invalid date "${value}"`);
      if (!zoned || text.length === 10) return iso[0];
    }
    date = new Date(text);
    if (!iso && !zoned && !Number.isNaN(date.getTime())) {
      date = new Date(
        Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
      );
    }
  }
  if (Number.isNaN(date.getTime())) throw new Error(`invalid date "${value}"`);
  return date.toISOString().slice(0, 10);
}

function countTokens(fields, provider) {
  const total = number(pick(fields, TOTAL_KEYS), "token");
  if (total !== undefined) return total;
  const keys = [...PART_KEYS];
  // xAI reports reasoning tokens separately from completion tokens.
  if (provider === "xai") keys.push(["reasoningtokens"]);
  const parts = keys
    .map((group) => number(pick(fields, group), "token"))
    .filter((n) => n !== undefined);
  return parts.length ? parts.reduce((a, b) => a + b, 0) : undefined;
}

// Flattens the nested objects that carry parts of a token count.
function flatten(object) {
  const fields = normalizeKeys(object);
  for (const key of ["cachecreation", "completiontokensdetails"]) {
    if (isObject(fields[key]))
      Object.assign(fields, normalizeKeys(fields[key]));
  }
  return fields;
}

const record = (date, tokens, requests, model) => ({
  date: toDate(date),
  tokens,
  requests,
  model: String(model || "unknown"),
});

function parseCsv(text, provider) {
  const { data, errors } = Papa.parse(text.replace(/^\uFEFF/, ""), {
    header: true,
    skipEmptyLines: "greedy",
  });
  const bad = errors.find((e) => e.type === "Quotes");
  if (bad) throw new Error(`malformed CSV: ${bad.message}`);
  const out = [];
  for (const row of data) {
    const fields = normalizeKeys(row);
    if (/errored/i.test(fields.kind ?? "")) continue;
    const tokens = countTokens(fields, provider);
    const requests = number(pick(fields, REQUEST_KEYS), "request");
    if (tokens === undefined && requests === undefined) continue;
    const date = pick(fields, DATE_KEYS);
    if (date === undefined || /total/i.test(date)) continue; // summary rows
    out.push(
      record(date, tokens ?? 0, requests ?? 1, pick(fields, MODEL_KEYS)),
    );
  }
  return out;
}

// Walks any JSON shape; date, model and request count are inherited from parent objects.
function walkJson(node, provider, context, out) {
  if (Array.isArray(node)) {
    for (const item of node) walkJson(item, provider, context, out);
    return;
  }
  if (!isObject(node)) return;
  const fields = flatten(node);
  const next = {
    date: pick(fields, DATE_KEYS) ?? context.date,
    model: pick(fields, MODEL_KEYS) ?? context.model,
    requests: number(pick(fields, REQUEST_KEYS), "request") ?? context.requests,
  };
  const tokens = countTokens(fields, provider);
  if (tokens !== undefined && next.date !== undefined) {
    out.push(record(next.date, tokens, next.requests ?? 1, next.model));
    return;
  }
  for (const value of Object.values(node)) walkJson(value, provider, next, out);
}

// Returns false if the object is not an OpenCode message.
function openCodeMessage(message, seen) {
  if (
    !isObject(message) ||
    !isObject(message.tokens) ||
    !isObject(message.time)
  )
    return false;
  const { input, output, reasoning, cache } = message.tokens;
  const tokens = [input, output, reasoning, cache?.read, cache?.write].reduce(
    (sum, value) => sum + (number(value, "token") ?? 0),
    0,
  );
  if (message.role !== "user" && tokens > 0) {
    const key = message.id ? `opencode|${message.id}` : Symbol();
    seen.set(
      key,
      record(
        message.time.created,
        tokens,
        1,
        message.modelID ?? message.model?.modelID,
      ),
    );
  }
  return true;
}

function parseJson(data, provider, seen, out) {
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.messages)
      ? data.messages
      : [data];
  if (
    provider.startsWith("gemini") &&
    list.filter((item) => collectGemini(item, seen)).length
  )
    return;
  const rest = list.filter(
    (item) => !openCodeMessage(item?.info ?? item, seen),
  );
  if (rest.length === list.length) walkJson(data, provider, {}, out);
  else walkJson(rest, provider, {}, out);
}

// The only log lines that carry usage or the model it belongs to.
const USAGE_LINE = /"(usage|token_count|turn_context|session_meta|tokens)"/;

function parseJsonLines(text, provider, seen, out, lenient) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && (!lenient || USAGE_LINE.test(line)));
  let codexModel;
  let codexTotal;
  lines.forEach((line, index) => {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      if (lenient) return;
      // A session still being written can end in a partial line.
      if (index === lines.length - 1 && index > 0) return;
      throw new Error(`invalid JSON on non-empty line ${index + 1}`);
    }
    if (!isObject(entry)) return;
    if (provider.startsWith("gemini") && collectGemini(entry, seen)) return;
    if (provider === "grok-local") {
      for (const m of grokUsage(entry))
        seen.set(
          "grok|" + m.id,
          record(new Date(m.time).toISOString(), m.tokens, m.requests, m.model),
        );
      return;
    }
    const payload = entry.payload;

    // Claude Code: one message can span several lines, and resumed sessions repeat history.
    if (entry.type === "assistant" && entry.message?.usage) {
      const { message } = entry;
      if (message.model === "<synthetic>") return;
      const tokens =
        countTokens(normalizeKeys(message.usage), "anthropic") ?? 0;
      const key = message.id
        ? `claude|${message.id}|${entry.requestId ?? ""}`
        : Symbol();
      if (!seen.has(key) || seen.get(key).tokens < tokens)
        seen.set(key, record(entry.timestamp, tokens, 1, message.model));
      return;
    }

    // Codex rollout files.
    if (entry.type === "turn_context" || entry.type === "session_meta") {
      codexModel = payload?.model ?? codexModel;
      return;
    }
    if (entry.type === "event_msg" && payload?.type === "token_count") {
      const info = payload.info;
      if (!info) return;
      const total =
        info.total_token_usage &&
        countTokens(normalizeKeys(info.total_token_usage), "openai");
      if (total !== undefined && total === codexTotal) return; // repeated event
      let tokens =
        info.last_token_usage &&
        countTokens(normalizeKeys(info.last_token_usage), "openai");
      if (tokens === undefined && total !== undefined)
        tokens = total >= (codexTotal ?? 0) ? total - (codexTotal ?? 0) : total;
      codexTotal = total;
      if (tokens > 0) {
        seen.set(
          `codex|${entry.timestamp}|${total}|${tokens}`,
          record(entry.timestamp, tokens, 1, info.model ?? codexModel),
        );
      }
      return;
    }

    // Any other JSONL, e.g. one API response per line.
    if (!["claude-local", "codex-local"].includes(provider))
      walkJson(entry, provider, {}, out);
  });
}

function parseFile(name, text, provider, seen, out, lenient) {
  const body = text.replace(/^\uFEFF/, "").trim();
  if (!body) return;
  const lower = name.toLowerCase().replace(/\.zst$/, "");
  if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson"))
    return parseJsonLines(body, provider, seen, out, lenient);
  if (lower.endsWith(".json") || /^[[{]/.test(body)) {
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      throw new Error("invalid JSON");
    }
    return parseJson(data, provider, seen, out);
  }
  if (
    lower.endsWith(".csv") ||
    lower.endsWith(".txt") ||
    !lower.includes(".")
  ) {
    out.push(...parseCsv(body, provider));
    return;
  }
  throw new Error("unsupported file type (use .csv, .json or .jsonl)");
}

async function readText(file) {
  if (!/\.zst$/i.test(file.name ?? "")) return file.text();
  const decoder = new TextDecoder();
  let text = "";
  const bytes = new Uint8Array(await file.arrayBuffer());
  for await (const part of unzstd([bytes]))
    text += decoder.decode(part, { stream: true });
  return text;
}

/**
 * @param {FileList|File[]} files
 * @param {string} provider one of PROVIDERS
 * @param {number|string} year four-digit year; records from other years are dropped
 * @param {{lenient?: boolean}} [options] lenient skips unreadable files and lines, for whole folders
 * @returns {Promise<{date:string,tokens:number,requests:number,model:string}[]>} one entry per date and model
 */
export async function importFiles(
  files,
  provider,
  year,
  { lenient = false } = {},
) {
  if (!PROVIDERS.includes(provider))
    throw new Error(`Unknown provider "${provider}".`);
  const wanted = String(year);
  if (!/^\d{4}$/.test(wanted)) throw new Error(`Invalid year "${year}".`);
  const list = Array.from(files ?? []);
  if (!list.length) throw new Error("No files selected.");

  const seen = new Map(); // de-duplicated local log messages, across all files
  const records = [];
  const sessions = []; // Mistral Vibe
  for (const file of list) {
    try {
      const text = await readText(file);
      if (provider === "mistral-local" && file.name?.endsWith(".json")) {
        sessions.push(JSON.parse(text));
        continue;
      }
      parseFile(file.name ?? "", text, provider, seen, records, lenient);
    } catch (error) {
      if (lenient) continue;
      throw new Error(
        `Could not import "${file.name ?? "file"}": ${error.message}.`,
        { cause: error },
      );
    }
  }

  for (const m of mistralUsage(sessions))
    records.push(
      record(new Date(m.time).toISOString(), m.tokens, m.requests, m.model),
    );
  const all = records.concat([...seen.values()]);
  if (!all.length)
    throw new Error(
      "No usage records found. Supported: CSV, JSON or JSONL files with dates and token counts.",
    );

  const totals = new Map();
  for (const item of all) {
    if (!item.date.startsWith(`${wanted}-`)) continue;
    const key = `${item.date}|${item.model}`;
    const sum = totals.get(key);
    if (sum) {
      sum.tokens += item.tokens;
      sum.requests += item.requests;
    } else totals.set(key, { ...item });
  }
  if (!totals.size)
    throw new Error(`No usage found for ${wanted} in the selected files.`);
  return [...totals.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.model.localeCompare(b.model),
  );
}

// Which tool wrote a file found in a chosen folder, judged by its name.
function logOwner(name) {
  if (/^rollout-.*\.jsonl(\.zst)?$/.test(name)) return "codex-local";
  if (/^(meta|session_.*)\.json$/.test(name)) return "mistral-local";
  if (name === "updates.jsonl") return "grok-local";
  if (/^session-.*\.jsonl?$/.test(name)) return "gemini-local";
  if (name.endsWith(".jsonl")) return "claude-local";
}

// Sorts a whole folder such as ~/.claude into sources: { "claude-local": rows, ... }
export async function importFolder(files, year) {
  const groups = {};
  for (const file of files) {
    const id = logOwner(file.name);
    // Files untouched since before the year cannot contain it.
    if (id && !(file.lastModified < Date.UTC(year, 0, 1) - 86400000))
      (groups[id] ??= []).push(file);
  }
  const data = {};
  for (const [id, group] of Object.entries(groups)) {
    try {
      data[id] = await importFiles(group, id, year, { lenient: true });
    } catch {
      // Nothing usable from this tool.
    }
  }
  const stats = files.find((file) => file.name === "stats-cache.json");
  if (stats) {
    const rows = data["claude-local"] ?? [];
    const known = new Map();
    for (const { date, tokens } of rows)
      known.set(date, (known.get(date) ?? 0) + tokens);
    try {
      const older = cachedClaudeDays(
        JSON.parse(await stats.text()),
        known,
      ).filter((row) => row.date.startsWith(`${year}-`));
      if (older.length)
        data["claude-local"] = [...older, ...rows].sort((a, b) =>
          a.date.localeCompare(b.date),
        );
    } catch {
      // Unreadable stats leave the transcripts as they are.
    }
  }
  if (!Object.keys(data).length)
    throw new Error(
      `No ${year} usage found in that folder. Choose .claude, .codex, .gemini, .vibe or .grok in your home folder.`,
    );
  return data;
}
