export const wrappedYear = 2026;
// Name, icon, and a shorter name for the card if needed.
export const sources = {
  "claude-local": ["Claude Code", "Claude"],
  "codex-local": ["Codex", "OpenAI"],
  "grokbuild-local": ["Grok Build + Bot", "Grok", "Grok"],
  "opencode-local": ["OpenCode", "OpenCode"],
  xai: ["Grok", "Grok"],
  grokteam: ["Grok Build team", "Grok"],
  openai: ["OpenAI", "OpenAI"],
  anthropic: ["Anthropic", "Anthropic"],
  "gemini-local": ["Gemini CLI", "geminicli"],
  "mistral-local": ["Mistral Vibe", "mistral"],
  "grok-local": ["Grok CLI", "Grok"],
  "antigravity-local": ["Antigravity", "antigravity"],
  "copilot-local": ["GitHub Copilot", "githubcopilot"],
  "cline-local": ["Cline", "cline"],
  "roocode-local": ["Roo Code", "roocode"],
  "kilocode-local": ["Kilo Code", "kilocode"],
  "amp-local": ["Amp", "amp"],
  "droid-local": ["Droid", ""],
  "goose-local": ["Goose", "goose"],
  "kimi-local": ["Kimi Code", "kimi"],
  "qwen-local": ["Qwen Code", "qwen"],
  "pi-local": ["Pi", "pi"],
  "openclaw-local": ["OpenClaw", "openclaw"],
  "hermes-local": ["Hermes", "hermesagent"],
  "zed-local": ["Zed", ""],
  "muse-local": ["Muse Code", "muse"],
  gemini: ["Gemini", "Gemini"],
  chatgpt: ["ChatGPT", "OpenAI"],
  bedrock: ["AWS Bedrock", "bedrock"],
  azure: ["Azure OpenAI", "azure"],
  lmstudio: ["LM Studio", "lmstudio"],
  google: ["Vertex AI", "google"],
  copilot: ["MS Copilot", "copilot"],
  windsurf: ["Windsurf", "windsurf"],
  kiro: ["Kiro", "kiro"],
  trae: ["Trae", "trae"],
  openrouter: ["OpenRouter", "openrouter"],
  ollama: ["Ollama", "ollama"],
  deepseek: ["DeepSeek", "deepseek"],
  mistral: ["Mistral", "mistral"],
  qwen: ["Qwen", "qwen"],
  kimi: ["Kimi", "kimi"],
  minimax: ["MiniMax", "minimax"],
  groq: ["Groq", "groq"],
  perplexity: ["Perplexity", "perplexity"],
  huggingface: ["HuggingFace", "huggingface"],
  cohere: ["Cohere", "cohere"],
  together: ["Together", "together"],
  fireworks: ["Fireworks", "fireworks"],
  cerebras: ["Cerebras", "cerebras"],
  lovable: ["Lovable", "lovable"],
  replit: ["Replit", "replit"],
  v0: ["v0", "v0"],
  zai: ["Zai", "zai"],
  nvidia: ["NVIDIA", "nvidia"],
  meta: ["Meta", "meta"],
  moonshot: ["Moonshot", "moonshot"],
  other: ["Other", ""],
};
// The tools the connect command looks for, by the name it takes.
export const localTools = Object.keys(sources)
  .filter((id) => id.endsWith("-local"))
  .map((id) => id.slice(0, -6));
// These could only be imported from files before, under other ids.
const renamed = {
  antigravity: "antigravity-local",
  githubcopilot: "copilot-local",
  roocode: "roocode-local",
  cline: "cline-local",
  amp: "amp-local",
  goose: "goose-local",
  cursor: "grokbuild-local",
};
// Everything saved in this browser: { 2026: { source: rows } }.
export function readSaved(text) {
  const saved = JSON.parse(text || "{}");
  for (const [year, data] of Object.entries(saved))
    saved[year] = Object.fromEntries(
      Object.entries(data).map(([key, rows]) => [
        key.replace(/^[^#]+/, (id) => renamed[id] ?? id),
        rows,
      ]),
    );
  return saved;
}
// Saved keys are a source id, plus "#2", "#3"... for further accounts of that source.
export const providerOf = (key) => key.split("#")[0];
export const accountNumber = (key) => Number(key.split("#")[1] ?? 1);
export const accountsOf = (data, id) =>
  Object.keys(data)
    .filter((key) => providerOf(key) === id)
    .sort((a, b) => accountNumber(a) - accountNumber(b));
export function newAccountKey(data, id) {
  let key = id;
  for (let n = 2; data[key]; n++) key = id + "#" + n;
  return key;
}
const fingerprint = (rows) =>
  rows
    .map((r) => [r.date, r.model, r.tokens, r.requests].join("|"))
    .sort()
    .join("\n");
export const sameUsage = (a, b) => fingerprint(a) === fingerprint(b);
// Tools delete old logs. Days an earlier scan still had tokens for are kept when a new one has none.
export function keepOlder(before, now) {
  const has = new Set(now.filter((r) => r.tokens).map((r) => r.date));
  const older = before.filter((r) => r.tokens && !has.has(r.date));
  const dates = new Set(older.map((r) => r.date));
  return [...now.filter((r) => !dates.has(r.date)), ...older].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}
export const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(
  " ",
);
export const compact = (n) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const day = 86400000;
export function analyze(data, year) {
  const daily = {},
    monthly = Array(12).fill(0),
    perMonth = months.map(() => new Map()),
    models = new Map(),
    timeBands = [0, 0, 0, 0];
  let requests = 0;
  const totals = new Map();
  Object.entries(data).forEach(([key, rows]) => {
    let total = 0;
    for (const r of rows) {
      total += r.tokens;
      r.timeBands?.forEach((value, i) => {
        timeBands[i] += value;
      });
      requests += r.requests;
      if (r.tokens || r.requests)
        daily[r.date] = (daily[r.date] || 0) + r.tokens;
      const month = Number(r.date.slice(5, 7)) - 1;
      monthly[month] += r.tokens;
      if (r.tokens)
        perMonth[month].set(
          r.model,
          (perMonth[month].get(r.model) || 0) + r.tokens,
        );
      models.set(r.model, (models.get(r.model) || 0) + r.tokens);
    }
    const id = providerOf(key);
    totals.set(id, (totals.get(id) || 0) + total);
  });
  const breakdown = [...totals]
    .map(([id, total]) => ({ id, total }))
    .sort((a, b) => b.total - a.total);
  // Account totals come without model names. They count, but are not a model to rank.
  const named = [...models].filter(([model]) => model !== "unknown");
  const ranked = named.length ? named : [...models];
  const days = [];
  for (let t = Date.UTC(year, 0); t < Date.UTC(year + 1, 0); t += day) {
    const date = new Date(t).toISOString().slice(0, 10);
    days.push({ date, value: daily[date] });
  }
  return {
    ...summarizeDays(days),
    requests,
    timeBands,
    days,
    monthly,
    leaders: perMonth.map((counts, i) => {
      const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
      if (!first) return null;
      return {
        model: second?.[1] === first[1] ? "Tie" : first[0],
        share: Math.round((100 * first[1]) / monthly[i]),
      };
    }),
    breakdown,
    modelCount: ranked.length,
    topModels: ranked.sort((a, b) => b[1] - a[1]).slice(0, 3),
    peak: monthly.some(Boolean)
      ? months[monthly.indexOf(Math.max(...monthly))]
      : null,
    year,
  };
}

export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function shortDate(date) {
  return date
    ? months[Number(date.slice(5, 7)) - 1] + " " + Number(date.slice(-2))
    : "—";
}

// Input is the chronological, gap-filled calendar (including inactive days).
export function summarizeDays(days) {
  const byWeekday = Array(7).fill(0),
    weekdayCounts = Array(7).fill(0);
  let peakDay = null,
    first = null,
    last = null,
    active = 0,
    tokens = 0,
    streak = 0,
    run = 0,
    streakStart = null,
    streakEnd = null;
  for (const [i, d] of days.entries()) {
    if (d.value === undefined) {
      run = 0;
      continue;
    }
    first ??= d.date;
    last = d.date;
    active++;
    tokens += d.value;
    const weekday = (new Date(d.date).getUTCDay() + 6) % 7;
    byWeekday[weekday] += d.value;
    weekdayCounts[weekday]++;
    if (d.value > 0 && (!peakDay || d.value > peakDay.value)) peakDay = d;
    if (++run > streak) {
      streak = run;
      streakStart = days[i - run + 1].date;
      streakEnd = d.date;
    }
  }
  const peakWeekday = tokens
    ? weekdays[byWeekday.indexOf(Math.max(...byWeekday))]
    : null;
  const weekendShare = tokens
    ? Math.round(((byWeekday[5] + byWeekday[6]) * 100) / tokens)
    : null;
  const averages = byWeekday.map((sum, i) =>
    weekdayCounts[i] ? sum / weekdayCounts[i] : null,
  );
  const topTen =
    active >= 30 && tokens
      ? Math.round(
          (100 *
            days
              .map((d) => d.value || 0)
              .sort((a, b) => b - a)
              .slice(0, 10)
              .reduce((a, b) => a + b, 0)) /
            tokens,
        )
      : null;
  return {
    averages,
    topTen,
    tokens,
    active,
    streak,
    streakStart,
    streakEnd,
    first,
    last,
    peakDay,
    byWeekday,
    peakWeekday,
    weekendShare,
  };
}
