// Claude Code deletes transcripts after 30 days by default but keeps daily totals per model in
// stats-cache.json. This returns those totals for days with no transcripts left.
// `known` maps each date that still has transcripts to its exact token count.
export function cachedClaudeDays(cache, known) {
  const days = [];
  for (const day of Array.isArray(cache?.dailyModelTokens)
    ? cache.dailyModelTokens
    : []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day?.date)) continue;
    const models = Object.entries(day.tokensByModel ?? {}).filter(
      ([model, n]) => model !== "<synthetic>" && Number.isFinite(n) && n > 0,
    );
    if (models.length) days.push({ date: day.date, models });
  }
  // The cache can count a response several times, or leave out cache tokens, depending on the
  // version that wrote it. Days found in both places show how far off it is on this computer.
  const ratios = days
    .filter((day) => known.get(day.date) > 0)
    .map(
      (day) =>
        known.get(day.date) / day.models.reduce((sum, [, n]) => sum + n, 0),
    )
    .sort((a, b) => a - b);
  const scale = ratios.length < 3 ? 1 : ratios[Math.floor(ratios.length / 2)];
  return days
    .filter((day) => !known.has(day.date))
    .flatMap(({ date, models }) =>
      models.map(([model, n]) => ({
        date,
        model,
        tokens: Math.max(1, Math.round(n * scale)),
        requests: 0,
      })),
    );
}
