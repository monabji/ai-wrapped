// Mistral Vibe keeps one running total per session: in meta.json, or in versions before 2.0 in
// session_*.json. There is no finer record, so a session counts on the day it started.
const count = (n) => (Number.isFinite(n) && n > 0 ? n : 0);

export function mistralUsage(files) {
  const sessions = new Map();
  for (const file of files) {
    const meta = file?.metadata ?? file;
    const time = Date.parse(meta?.start_time);
    if (!meta?.session_id || !time) continue;
    const { stats, token_usage: usage } = meta;
    const config = meta.config ?? meta.agent_config;
    const session = {
      id: meta.session_id,
      parent: meta.parent_session_id,
      time,
      model: config?.model_name || config?.active_model || "Mistral",
      input: Math.max(
        count(stats?.session_prompt_tokens),
        count(usage?.input_tokens),
      ),
      output: Math.max(
        count(stats?.session_completion_tokens),
        count(usage?.output_tokens),
      ),
      requests: count(stats?.steps),
    };
    const old = sessions.get(session.id);
    if (!(old?.input + old?.output >= session.input + session.output))
      sessions.set(session.id, session);
  }
  return [...sessions.values()]
    .map(({ id, parent, time, model, input, output, requests }) => {
      // Compacting a chat starts a new session that carries the old totals along.
      const from = sessions.get(parent);
      const carried = from && input >= from.input && output >= from.output;
      return {
        id,
        time,
        model,
        tokens: input + output - (carried ? from.input + from.output : 0),
        requests: Math.max(1, requests - (carried ? from.requests : 0)),
      };
    })
    .filter((session) => session.tokens);
}
