export const sources = {
  "claude-local": ["Claude Code", "Claude", "Claude Opus 4.6"],
  "codex-local": ["Codex", "OpenAI", "GPT-5.4"],
  cursor: ["Cursor", "Cursor", "Claude Sonnet 4.6"],
  "opencode-local": ["OpenCode", "OpenCode", "DeepSeek V3"],
  xai: ["Grok", "Grok", "Grok 4"],
  openai: ["OpenAI", "OpenAI"],
  anthropic: ["Anthropic", "Anthropic"],
  "gemini-local": ["Gemini CLI", "geminicli"],
  antigravity: ["Antigravity", "antigravity"],
  gemini: ["Gemini", "Gemini"],
  chatgpt: ["ChatGPT", "OpenAI"],
  githubcopilot: ["GitHub Copilot", "githubcopilot"],
  roocode: ["Roo Code", "roocode"],
  bedrock: ["AWS Bedrock", "bedrock"],
  azure: ["Azure OpenAI", "azure"],
  lmstudio: ["LM Studio", "lmstudio"],
  google: ["Vertex AI", "google"],
  copilot: ["MS Copilot", "copilot"],
  windsurf: ["Windsurf", "windsurf"],
  cline: ["Cline", "cline"],
  kiro: ["Kiro", "kiro"],
  amp: ["Amp", "amp"],
  goose: ["Goose", "goose"],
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
export const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(
  " ",
);
export const compact = (n) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
const day = 86400000;
export function demo(year) {
  let seed = year * 33;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const data = {};
  const ids = Object.keys(sources).slice(0, 5);
  for (const id of ids) data[id] = [];
  for (
    let t = Date.UTC(year, 0);
    t < Math.min(Date.now(), Date.UTC(year + 1, 0));
    t += day
  ) {
    const dt = new Date(t);
    if (rand() < (dt.getUTCDay() % 6 === 0 ? 0.36 : 0.12)) continue;
    const size =
      rand() ** 1.65 *
      [0.42, 0.5, 0.76, 0.58, 0.85, 0.68, 0.91, 1.16, 0.95, 1.34, 1.07, 1.6][
        dt.getUTCMonth()
      ];
    ids.forEach((id, i) => {
      const tokens = Math.round(
        size * 310000 * [0.43, 0.28, 0.16, 0.09, 0.04][i] * rand() * 2,
      );
      if (tokens)
        data[id].push({
          date: dt.toISOString().slice(0, 10),
          tokens,
          requests: Math.ceil(tokens / 1900),
          timeBands: [0, 1, 2, 3].map((b) =>
            b === (t / day + i * 3) % 4 ? tokens : 0,
          ),
          model: sources[id][2],
        });
    });
  }
  return data;
}
export function analyze(data, year) {
  const daily = {},
    monthly = Array(12).fill(0),
    perMonth = months.map(() => new Map()),
    models = new Map(),
    timeBands = [0, 0, 0, 0];
  let requests = 0;
  const breakdown = Object.entries(data)
    .map(([id, rows]) => {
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
      return { id, total };
    })
    .sort((a, b) => b.total - a.total);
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
    modelCount: models.size,
    topModels: [...models].sort((a, b) => b[1] - a[1]).slice(0, 3),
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
