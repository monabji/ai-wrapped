export const sources = {
  "claude-local": ["Claude Code", "Claude", "Claude Opus 4.6"],
  "codex-local": ["Codex", "OpenAI", "GPT-5.4"],
  cursor: ["Cursor", "Cursor", "Claude Sonnet 4.6"],
  "opencode-local": ["OpenCode", "OpenCode", "DeepSeek V3"],
  xai: ["Grok", "Grok", "Grok 4"],
  openai: ["OpenAI", "OpenAI"],
  anthropic: ["Anthropic", "Anthropic"],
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
          model: sources[id][2],
        });
    });
  }
  return data;
}
export function analyze(data, year) {
  const daily = {},
    monthly = Array(12).fill(0),
    models = new Map();
  let tokens = 0,
    requests = 0,
    active = 0,
    streak = 0,
    run = 0;
  const breakdown = Object.entries(data)
    .map(([id, rows]) => {
      let total = 0;
      for (const r of rows) {
        tokens += r.tokens;
        total += r.tokens;
        requests += r.requests;
        if (r.tokens || r.requests)
          daily[r.date] = (daily[r.date] || 0) + r.tokens;
        monthly[Number(r.date.slice(5, 7)) - 1] += r.tokens;
        models.set(r.model, (models.get(r.model) || 0) + r.tokens);
      }
      return { id, total };
    })
    .sort((a, b) => b.total - a.total);
  const days = [];
  for (let t = Date.UTC(year, 0); t < Date.UTC(year + 1, 0); t += day) {
    const date = new Date(t).toISOString().slice(0, 10);
    if (date in daily) {
      active++;
      streak = Math.max(streak, ++run);
    } else run = 0;
    days.push({ date, value: daily[date] });
  }
  return {
    tokens,
    requests,
    active,
    streak,
    days,
    monthly,
    breakdown,
    modelCount: models.size,
    topModels: [...models].sort((a, b) => b[1] - a[1]).slice(0, 3),
    peak: months[monthly.indexOf(Math.max(...monthly))],
    year,
  };
}
