import test from "node:test";
import assert from "node:assert/strict";
import { buildCycleWindows, composedCycleBounds, planGradingText } from "./index.js";

const NOW = Date.parse("2026-12-21T12:00:00Z");

/** A 24-week plan, 1 Jul to 12 Dec 2026, one deliverable a week. */
const plan = (extra = {}) => ({
  widget: "COMPOSED",
  fields: [
    { id: "done", kind: "checkbox", label: "Deliverable finished" },
    { id: "reviewed", kind: "checkbox", label: "Reviewed with lead", optional: true },
    { id: "evidence", kind: "text", label: "Evidence", optional: true },
  ],
  composed: {
    cadence: "weekly",
    cycleStart: "2026-07-01",
    cycleEnd: "2026-12-12",
    periods: Array.from({ length: 24 }, (_, i) => ({ key: `w${i + 1}`, label: `Step ${i + 1}` })),
  },
  ...extra,
});

const windowsOf = (spec, entries = []) =>
  buildCycleWindows({ entries, cadence: "weekly", now: NOW, ...composedCycleBounds(spec) }).windows;

const week = (n, values = { done: true }) => {
  const w = windowsOf(plan())[n - 1];
  return { ts: (w.start + w.end) / 2, value: { periodKey: w.key, values } };
};
const weeks = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => week(from + i));

/** What the monthly tracker this plan replaced had logged. */
const oldMonths = ["07", "08", "09", "10", "11"].map((m) => ({
  ts: Date.parse(`2026-${m}-16T12:00:00Z`),
  value: { periodKey: `2026-${m}`, values: { done: true } },
}));

const byTs = (list) => [...list].sort((a, b) => a.ts - b.ts);

test("entries of a replaced plan with another cadence don't fill the new plan's weeks", () => {
  assert.equal(windowsOf(plan(), oldMonths).filter((w) => w.filled).length, 0);
  assert.equal(windowsOf(plan(), [...oldMonths, week(1)]).filter((w) => w.filled).length, 1);
});

test("entries without a plan's period key still fill by date", () => {
  const ts = Date.parse("2026-07-16T12:00:00Z");
  for (const value of [3, { periodKey: null, values: {} }, { periodKey: "2026-07", items: [] }]) {
    assert.equal(windowsOf(plan(), [{ ts, value }]).filter((w) => w.filled).length, 1);
  }
});

test("the count is finished weeks of the plan, not entries", () => {
  const text = planGradingText(plan(), byTs([...oldMonths, ...weeks(1, 21)]), NOW);
  assert.match(text, /21 of 24 weekly periods complete/);
  assert.match(text, /Not complete: 2026-W22 Step 22, 2026-W23 Step 23, 2026-W24 Step 24\./);
  assert.match(text, /The cycle is over/);
  assert.match(text, /Ignored 5 entries/);
  assert.doesNotMatch(text, /2026-07:/);
});

test("weeks sort by date, so week 9 doesn't come after week 24", () => {
  const text = planGradingText(plan(), weeks(1, 24), NOW);
  const order = [...text.matchAll(/^• 2026-W(\d+) /gm)].map((m) => Number(m[1]));
  assert.equal(order[0], 24);
  assert.deepEqual(order, [...order].sort((a, b) => b - a));
  assert.match(text, /24 of 24 weekly periods complete/);
  assert.match(text, /in a row: 24/);
});

test("a gap breaks the streak", () => {
  const text = planGradingText(plan(), [...weeks(1, 9), ...weeks(11, 24)], NOW);
  assert.match(text, /in a row: 14/);
});

test("an unticked deliverable is not complete", () => {
  const text = planGradingText(plan(), [...weeks(1, 23), week(24, { done: false })], NOW);
  assert.match(text, /23 of 24 weekly periods complete/);
  assert.match(text, /Not complete: 2026-W24 Step 24\./);
});

test("the last entry for a week wins", () => {
  const text = planGradingText(plan(), [week(1, { done: true }), week(1, { done: false })], NOW);
  assert.match(text, /0 of 24 weekly periods complete/);
});

test("reviews early in a long plan are still reported, with their dates", () => {
  const entries = weeks(1, 24).map((e, i) =>
    i === 3 || i === 19 ? { ...e, value: { ...e.value, values: { done: true, reviewed: true } } } : e,
  );
  const text = planGradingText(plan(), entries, NOW);
  assert.match(text, /Reviewed with lead: 2 periods \(2026-W4 from 2026-07-19, 2026-W20 from 2026-11-08\)/);
});

test("a tracker saved after an authored plan ended still owes the plan's weeks", () => {
  const text = planGradingText(plan({ createdAt: "2026-12-21T10:00:00Z" }), weeks(1, 21), NOW);
  assert.match(text, /21 of 24 weekly periods complete/);
  assert.match(text, /Not complete: 2026-W22/);
});

test("an open-ended cadence only counts from when tracking started", () => {
  const spec = { ...plan(), composed: { cadence: "monthly" } };
  const month = (m) => ({
    ts: Date.parse(`2026-${m}-16T12:00:00Z`),
    value: { periodKey: `2026-${m}`, values: { done: true } },
  });
  const text = planGradingText(spec, ["10", "11"].map(month), NOW);
  assert.match(text, /2 of 3 monthly periods complete/);
  assert.match(text, /still running: 2 of 3/);
  assert.doesNotMatch(text, /Not complete/);
});

test("text stays inside the grading request's limit", () => {
  const long = weeks(1, 24).map((e) => ({
    ...e,
    value: { ...e.value, values: { done: true, evidence: "x".repeat(3000) } },
  }));
  const text = planGradingText(plan(), long, NOW);
  assert.ok(text.length < 6500, String(text.length));
  assert.match(text, /24 of 24 weekly periods complete/);
});

test("a plan without a cadence is one record", () => {
  const spec = { ...plan(), composed: {} };
  const text = planGradingText(spec, [{ ts: NOW, value: { periodKey: null, values: { done: true, evidence: "a.pdf" } } }], NOW);
  assert.match(text, /record — COMPLETE/);
  assert.match(text, /Evidence: a\.pdf/);
});

test("nothing logged returns nothing", () => {
  assert.equal(planGradingText(plan(), [], NOW), "");
});
