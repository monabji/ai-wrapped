// Grok CLI logs one entry per finished turn in updates.jsonl, with totals for each model.
const count = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
// Cached tokens are part of the input. Reasoning is part of the output.
const total = (u) =>
  Math.max(
    count(u?.inputTokens),
    count(u?.cachedReadTokens) + count(u?.cacheCreationTokens),
  ) + count(u?.outputTokens);

export function grokUsage(entry) {
  const update = entry?.params?.update;
  if (update?.sessionUpdate !== "turn_completed" || !update.usage) return [];
  const { timestamp } = entry;
  const time =
    entry.params._meta?.agentTimestampMs ??
    (timestamp < 1e12 ? timestamp * 1000 : timestamp);
  if (!count(time)) return [];
  const models = Object.entries(update.usage.modelUsage ?? {}).filter(
    ([model, usage]) => model && total(usage),
  );
  return (models.length ? models : [["grok", update.usage]])
    .map(([model, usage]) => ({
      // Forked sessions repeat their parent's turns, so the session id is left out.
      id: `${update.prompt_id ?? ""}:${time}:${model}`,
      time,
      model,
      tokens: total(usage),
      requests:
        count(usage.modelCalls) ||
        (models.length < 2 && count(update.usage.modelCalls)) ||
        1,
    }))
    .filter((turn) => turn.tokens);
}
