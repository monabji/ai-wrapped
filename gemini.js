export function geminiUsage(entry) {
  const m = entry?.message ?? entry;
  if (m?.type !== "gemini" || !m.tokens || !m.timestamp) return;
  const t = m.tokens;
  const tokens =
    t.total ??
    (t.input ?? 0) + (t.output ?? 0) + (t.thoughts ?? 0) + (t.tool ?? 0);
  if (
    !Number.isSafeInteger(tokens) ||
    tokens <= 0 ||
    !Number.isFinite(Date.parse(m.timestamp))
  )
    return;
  return {
    id: m.id ?? m.timestamp,
    time: Date.parse(m.timestamp),
    tokens,
    model: m.model || "Gemini",
  };
}
