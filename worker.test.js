import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";
import { linkReport } from "./analytics/links.mjs";

const site = "https://tokenflex.codes";
function setup() {
  const db = new DatabaseSync(":memory:");
  const prepare = (sql, args = []) => ({
    bind: (...values) => prepare(sql, values),
    run: () => db.prepare(sql).run(...args),
  });
  const DB = { prepare, batch: async (all) => all.map((s) => s.run()) };
  const send = async (event, origin = site) =>
    (
      await worker.fetch(
        new Request(site + "/api/count", {
          method: "POST",
          headers: { Origin: origin },
          body: JSON.stringify(event),
        }),
        { DB },
      )
    ).status;
  return { db, send };
}

test("tagged visits and exports are counted per link", async () => {
  const { db, send } = setup();
  assert.equal(await send({ kind: "visit", from: "reddit" }), 204);
  assert.equal(await send({ kind: "visit", from: "reddit" }), 204);
  assert.equal(await send({ kind: "visit", from: "x-reply" }), 204);
  const card = { kind: "png", size: "post", from: "reddit" };
  assert.equal(await send({ ...card, first: true }), 204);
  assert.equal(await send({ ...card, first: false }), 204);
  // Untagged exports still count, as before.
  assert.equal(await send({ kind: "gif", size: "wide", first: true }), 204);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM exports").get().n, 3);
  const rows = db.prepare(linkReport).all("2020-01-01T00:00:00.000Z");
  assert.deepEqual(
    rows.map((r) => ({ ...r })),
    [
      { tag: "reddit", visits: 2, people: 1, images: 2 },
      { tag: "x-reply", visits: 1, people: 0, images: 0 },
    ],
  );
});

test("bad tags and other sites are refused", async () => {
  const { send } = setup();
  assert.equal(await send({ kind: "visit" }), 400);
  assert.equal(await send({ kind: "visit", from: "<b>" }), 400);
  assert.equal(await send({ kind: "visit", from: "a".repeat(33) }), 400);
  assert.equal(await send({ kind: "nope", size: "post", from: "x" }), 400);
  assert.equal(await send({ kind: "visit", from: "x" }, "https://a.b"), 403);
});
