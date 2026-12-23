// Carries scanned totals from the connector to the site inside a URL fragment, which browsers never send to a server.
import { sources, wrappedYear } from "./stats.js";

export const handoffPrefix = "#connect=";

const pipe = async (bytes, stream) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes]).stream().pipeThrough(stream),
    ).arrayBuffer(),
  );

export async function encodeHandoff(data) {
  const bytes = await pipe(
    new TextEncoder().encode(JSON.stringify(data)),
    new CompressionStream("gzip"),
  );
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return (
    handoffPrefix +
    btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  );
}

const count = (n) => Number.isFinite(n) && n >= 0;
const validRow = (r) =>
  /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(r?.date) &&
  r.date.startsWith(wrappedYear + "-") &&
  count(r.tokens) &&
  count(r.requests) &&
  typeof r.model === "string" &&
  r.model.length <= 200 &&
  (r.timeBands === undefined ||
    (Array.isArray(r.timeBands) &&
      r.timeBands.length === 4 &&
      r.timeBands.every(count)));

// Anyone can craft a link, so everything in it is checked before it is saved.
export async function decodeHandoff(hash) {
  let data;
  try {
    const text = atob(
      hash.slice(handoffPrefix.length).replace(/-/g, "+").replace(/_/g, "/"),
    );
    const bytes = await pipe(
      Uint8Array.from(text, (c) => c.charCodeAt(0)),
      new DecompressionStream("gzip"),
    );
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    data = null;
  }
  const entries = data && typeof data === "object" ? Object.entries(data) : [];
  if (
    !entries.length ||
    !entries.every(
      ([id, rows]) =>
        id.endsWith("-local") &&
        Object.hasOwn(sources, id) &&
        Array.isArray(rows) &&
        rows.length &&
        rows.every(validRow),
    )
  )
    throw new Error("This connect link is incomplete. Run the command again.");
  return Object.fromEntries(
    entries.map(([id, rows]) => [
      id,
      rows.map(({ date, model, tokens, requests, timeBands }) => ({
        date,
        model,
        tokens,
        requests,
        ...(timeBands && { timeBands }),
      })),
    ]),
  );
}
