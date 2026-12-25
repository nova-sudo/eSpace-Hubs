import test from "node:test";
import assert from "node:assert/strict";
import { aimWords, counterHistory } from "./counter-history.js";

const Q = [0, 1, 2, 3].map((i) => ({ start: i * 100, end: (i + 1) * 100 }));
const base = { windows: Q, unit: "sessions", words: ["quarter", "quarters"], target: { op: ">=", value: 6 }, now: 350 };
const at = (ts, value) => ({ ts, value });

test("under target in the open period: nothing to add to '4 / 6+ sessions'", () => {
  assert.equal(counterHistory({ ...base, entries: [at(310, 1), at(320, 3)] }), null);
});

test("met in the open period: still nothing about earlier ones", () => {
  assert.equal(counterHistory({ ...base, entries: [at(310, 6)] }), null);
});

test("a missed earlier period is counted, the open one is not", () => {
  assert.equal(
    counterHistory({ ...base, entries: [at(110, 6), at(210, 2), at(310, 4)] }),
    "Reached 6+ sessions in 1 of 2 earlier quarters · 12 sessions in total",
  );
});

test("an empty period after the first one is a miss, before it isn't", () => {
  assert.equal(
    counterHistory({ ...base, entries: [at(110, 6), at(310, 4)] }),
    "Reached 6+ sessions in 1 of 2 earlier quarters · 10 sessions in total",
  );
});

test("no target: only the total, and only once it differs from the open period", () => {
  assert.equal(counterHistory({ ...base, target: null, entries: [at(310, 4)] }), null);
  assert.equal(counterHistory({ ...base, target: null, entries: [at(210, 2), at(310, 4)] }), "6 sessions in total");
});

test("a ceiling doesn't take credit for a period nobody logged", () => {
  const target = { op: "<=", value: 3 };
  assert.equal(
    counterHistory({ ...base, target, unit: "bugs", entries: [at(10, 2), at(310, 1)] }),
    "Stayed at 3 or fewer bugs in 1 of 1 earlier logged quarter · 3 bugs in total",
  );
});

test("targets in words", () => {
  assert.deepEqual([aimWords(">=", 2), aimWords("<=", 2), aimWords("=", 2)], ["2+", "2 or fewer", "exactly 2"]);
});
