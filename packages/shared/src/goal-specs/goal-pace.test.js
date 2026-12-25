import test from "node:test";
import assert from "node:assert/strict";
import { goalPace, paceMeta } from "./index.js";

const DAY = 86_400_000;
const start = 0;
const end = 100 * DAY;
const six = { op: ">=", value: 6 };
const limit = { op: "<=", value: 120 };
const verdict = (f) => goalPace({ start, end, now: 50 * DAY, ...f })?.verdict;

test("at least: judged against an even pace", () => {
  assert.deepEqual(goalPace({ have: 4, target: six, start, end, now: 93 * DAY }), {
    have: 4, need: 6, expectedByNow: 5, verdict: "behind",
  });
  assert.equal(verdict({ have: 3, target: six }), "on_track");
  assert.equal(verdict({ have: 2, target: six }), "behind");
});

test("a whole target expects whole steps, a fractional one does not", () => {
  assert.equal(goalPace({ have: 1, target: six, start, end, now: 30 * DAY }).verdict, "on_track");
  assert.equal(goalPace({ have: 1, target: { op: ">=", value: 6.5 }, start, end, now: 30 * DAY }).verdict, "behind");
});

test("exactly met", () => {
  assert.equal(verdict({ have: 6, target: six }), "met");
  assert.equal(verdict({ have: 6, target: { op: ">", value: 6 } }), "on_track");
  assert.equal(verdict({ have: 120, target: limit }), "on_track");
  assert.equal(verdict({ have: 120, target: limit, now: end }), "met");
  assert.equal(verdict({ have: 120, target: { op: "<", value: 120 } }), "over_limit");
});

test("over a limit, whatever time is left", () => {
  assert.equal(verdict({ have: 275, target: limit }), "over_limit");
  assert.equal(verdict({ have: 275, target: limit, now: end + DAY }), "over_limit");
});

test("an exact target", () => {
  const exact = { op: "=", value: 4 };
  assert.equal(verdict({ have: 4, target: exact }), "met");
  assert.equal(verdict({ have: 2, target: exact }), "on_track");
  assert.equal(verdict({ have: 5, target: exact }), "over_limit");
});

test("a window that has not started expects nothing", () => {
  const p = goalPace({ have: 0, target: six, start, end, now: -DAY });
  assert.equal(p.expectedByNow, 0);
  assert.equal(p.verdict, "on_track");
});

test("a window that has ended is met or missed", () => {
  assert.equal(verdict({ have: 5, target: six, now: end }), "missed");
  assert.equal(verdict({ have: 7, target: six, now: end }), "met");
});

test("without dates the reading is judged as it stands", () => {
  const rate = { op: ">=", value: 95 };
  assert.equal(goalPace({ have: 90, target: rate }).verdict, "behind");
  assert.equal(goalPace({ have: 96, target: rate }).verdict, "met");
  assert.equal(goalPace({ have: 60, target: limit }).verdict, "met");
});

test("null without a numeric target or a reading", () => {
  assert.equal(goalPace({ have: 3, target: null }), null);
  assert.equal(goalPace({ have: 3, target: { op: ">=", value: null } }), null);
  assert.equal(goalPace({ have: 3, target: { op: "about", value: 3 } }), null);
  assert.equal(goalPace({ have: null, target: six }), null);
  assert.equal(goalPace({ have: NaN, target: six }), null);
  assert.equal(goalPace(), null);
});

test("a verdict has one name, and a limit has its own", () => {
  assert.equal(paceMeta("behind").label, "Behind target");
  assert.equal(paceMeta("met", { op: ">=" }).label, "Target met");
  assert.equal(paceMeta("met", { op: "<=" }).label, "Within target");
  assert.deepEqual(paceMeta("over_limit", { op: "<=" }), { label: "Above target", tone: "peach" });
  assert.equal(paceMeta("over_limit", { op: "<=", budget: true }).label, "Over the limit");
});
