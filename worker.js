// The public site is static. This only counts image exports (which button and which size) and
// visits from tagged links such as /?from=reddit. No IP address, identifier or usage data is
// stored.
const kinds = ["png", "gif", "video", "copy", "x", "instagram"];
const sizes = ["post", "wide", "story"];
const tag = /^[a-z0-9-]{1,32}$/;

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
    const from =
      typeof event?.from === "string" && tag.test(event.from) && event.from;
    const visit = event?.kind === "visit";
    if (
      visit
        ? !from
        : !kinds.includes(event?.kind) || !sizes.includes(event.size)
    )
      return reply(400);
    const first = event.first === true ? 1 : 0;
    const work = [];
    if (!visit)
      work.push(
        env.DB.prepare(
          "CREATE TABLE IF NOT EXISTS exports (at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, kind TEXT NOT NULL, size TEXT NOT NULL, first INTEGER NOT NULL)",
        ),
        env.DB.prepare(
          "INSERT INTO exports (kind, size, first) VALUES (?, ?, ?)",
        ).bind(event.kind, event.size, first),
      );
    // A separate table, because the exports table was already live without a tag.
    if (from)
      work.push(
        env.DB.prepare(
          "CREATE TABLE IF NOT EXISTS links (at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, tag TEXT NOT NULL, visit INTEGER NOT NULL, first INTEGER NOT NULL)",
        ),
        env.DB.prepare(
          "INSERT INTO links (tag, visit, first) VALUES (?, ?, ?)",
        ).bind(from, visit ? 1 : 0, visit ? 0 : first),
      );
    await env.DB.batch(work);
    return reply(204);
  },
};
