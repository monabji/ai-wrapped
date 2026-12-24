// Made-up usage for the example card on the start page. Never saved or mixed with real data.
import { wrappedYear as year } from "./stats.js";

export function sampleUsage() {
  let seed = 11;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // source, model, first month, last month, share of a day's tokens
  const tools = [
    ["claude-local", "claude-opus-5-5", 5, 11, 1],
    ["claude-local", "claude-sonnet-5-5", 0, 11, 0.45],
    ["codex-local", "gpt-5.3-codex", 1, 11, 0.6],
    ["grokbuild-local", "composer", 0, 7, 0.4],
    ["gemini-local", "gemini-3-pro", 2, 9, 0.18],
  ];
  const pace = [3, 4, 5, 5, 7, 9, 8, 11, 13, 16, 21, 17];
  const data = {};
  for (let t = Date.UTC(year, 0, 4); t < Date.UTC(year, 11, 21); t += 864e5) {
    const day = new Date(t);
    const month = day.getUTCMonth();
    const weekend = day.getUTCDay() % 6 === 0;
    const sprint = month === 9 || (month === 10 && day.getUTCDate() < 12);
    if (random() < (sprint ? 0 : weekend ? 0.62 : 0.17)) continue;
    const size = pace[month] * 1e6 * (0.25 + 1.9 * random() ** 2);
    for (const [id, model, from, to, share] of tools) {
      if (month < from || month > to || random() < 0.25) continue;
      const tokens = Math.round(size * share * (0.5 + random()));
      (data[id] ??= []).push({
        date: day.toISOString().slice(0, 10),
        model,
        tokens,
        requests: Math.ceil(tokens / 95000),
      });
    }
  }
  return data;
}
