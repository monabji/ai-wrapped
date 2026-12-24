// The public site is static. This only counts image exports: which button and which size.
// No IP address, identifier or usage data is stored.
const kinds = ["png", "gif", "video", "copy", "x", "instagram"];
const sizes = ["post", "wide", "story"];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const reply = (status) => new Response(null, { status });
    if (url.pathname !== "/api/count") return reply(404);
    if (request.method !== "POST") return reply(405);
    if (request.headers.get("Origin") !== url.origin) return reply(403);
    let event;
    try {
      event = JSON.parse(await request.text());
    } catch {
      return reply(400);
    }
    if (!kinds.includes(event?.kind) || !sizes.includes(event.size))
      return reply(400);
    await env.DB.batch([
      env.DB.prepare(
        "CREATE TABLE IF NOT EXISTS exports (at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, kind TEXT NOT NULL, size TEXT NOT NULL, first INTEGER NOT NULL)",
      ),
      env.DB.prepare(
        "INSERT INTO exports (kind, size, first) VALUES (?, ?, ?)",
      ).bind(event.kind, event.size, event.first === true ? 1 : 0),
    ]);
    return reply(204);
  },
};
