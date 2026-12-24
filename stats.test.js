import test from "node:test";
import assert from "node:assert/strict";
import { sampleUsage } from "./sample.js";
import { analyze, newAccountKey, sources } from "./stats.js";

test("the example card only shows known tools", () => {
  for (const id of Object.keys(sampleUsage())) assert.ok(sources[id], id);
});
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
test("counts active dates, streak endpoints and weekday usage across leap day", () => {
  const rows = ["02-28", "02-29", "03-01", "03-03"].map((d, i) => ({
    date: "2024-" + d,
    model: "Model",
    tokens: 10 * (i + 1),
    requests: 1,
  }));
  const s = analyze({ a: rows }, 2024);
  assert.deepEqual(s.byWeekday, [0, 0, 10, 20, 30, 0, 40]);
  assert.equal(s.peakWeekday, "Sun");
  assert.equal(s.weekendShare, 40);
  assert.equal(s.peakDay.date, "2024-03-03");
  assert.equal(s.streakStart, "2024-02-28");
  assert.equal(s.streakEnd, "2024-03-01");
  assert.equal(s.first, "2024-02-28");
  assert.equal(s.last, "2024-03-03");
});
test("does not invent a peak for missing usage", () => {
  const s = analyze({}, 2026);
  assert.equal(s.peakDay, null);
  assert.equal(s.peakWeekday, null);
  assert.equal(s.weekendShare, null);
  assert.equal(s.peak, null);
});
test("combines timed and untimed usage without filling missing hours", () => {
  const row = { date: "2026-03-02", model: "A", tokens: 25, requests: 1 };
  const s = analyze(
    {
      a: [{ ...row, timeBands: [5, 20, 0, 0] }],
      b: [
        { ...row, tokens: 75, model: "B" },
        { ...row, date: "2026-03-09" },
      ],
    },
    2026,
  );
  assert.deepEqual(s.timeBands, [5, 20, 0, 0]);
  assert.equal(s.tokens, 125);
  assert.equal(s.averages[0], 62.5);
  assert.equal(s.averages[1], null);
  assert.deepEqual(s.leaders[2], { model: "B", share: 60 });
  assert.equal(s.leaders[1], null);
  assert.equal(s.topTen, null);
});

test("adds up several accounts of one provider", () => {
  const rows = (tokens) => [
    { date: "2026-02-01", tokens, requests: 1, model: "model" },
  ];
  const data = { cursor: rows(10), "cursor#2": rows(30) };
  const s = analyze(data, 2026);
  assert.deepEqual(s.breakdown, [{ id: "cursor", total: 40 }]);
  assert.equal(s.tokens, 40);
  assert.equal(newAccountKey(data, "cursor"), "cursor#3");
  assert.equal(newAccountKey({}, "cursor"), "cursor");
});
