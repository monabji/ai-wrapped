import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "./stats.js";
test("combines providers, counting shared dates only once across leap day", () => {
  const row = (date) => ({
    date: "2024-" + date,
    tokens: 20,
    requests: 1,
    model: "model",
  });
  const s = analyze(
    {
      a: [row("02-28"), row("02-29")],
      b: [row("02-29"), row("03-01"), row("03-03")],
    },
    2024,
  );
  assert.equal(s.days.length, 366);
  assert.equal(s.streak, 3);
  assert.equal(s.active, 4);
  assert.equal(s.tokens, 100);
  assert.equal(s.requests, 5);
  assert.equal(s.monthly[1], 60);
  assert.equal(s.peak, "Feb");
});
test("ranks models by combined tokens across providers", () => {
  const row = (model, tokens) => ({
    model,
    tokens,
    requests: 1,
    date: "2026-01-02",
  });
  const result = analyze(
    {
      a: [row("A", 40), row("B", 65)],
      b: [row("A", 30), row("C", 10), row("D", 20)],
    },
    2026,
  );
  assert.deepEqual(result.topModels, [
    ["A", 70],
    ["B", 65],
    ["D", 20],
  ]);
  assert.equal(result.modelCount, 4);
  assert.equal(result.tokens, 165);
});
