import test from "node:test";
import assert from "node:assert/strict";
import { numericTarget } from "@/features/goal-inputs";
import { goalTarget } from "./goal-target.js";

const NOW = Date.UTC(2026, 11, 25, 12);
const at = (iso, value) => ({ ts: Date.parse(`${iso}T12:00:00Z`), value });
const manual = (widget, m) => ({ widget, kind: "manual", manual: m });
const auto = (widget, source) => ({ widget, kind: "auto", source });
const line = (f) => goalTarget({ now: NOW, dueDate: "2026-12-31", ...f })?.line;

test("a counter counts this period against its target", () => {
  const spec = manual("COUNTER", { cadence: "quarterly", unit: "sessions", target: { op: ">=", value: 6 } });
  const entries = [at("2026-09-06", 9), at("2026-10-06", 1), at("2026-11-05", 1), at("2026-12-03", 2)];
  const t = goalTarget({ spec, entries, now: NOW });
  assert.equal(t.line, "4 of 6 sessions, 7 days left");
  assert.equal(t.verdict, "behind");
  assert.equal(t.short, 2);
  assert.equal(line({ spec, entries: [at("2026-12-03", 6)] }), "6 of 6 sessions, target met");
  assert.equal(line({ spec, entries: [at("2026-12-03", 8)] }), "8 sessions, past the 6 target");
});

test("downtime over its limit is said, however well it is logged", () => {
  const spec = manual("INCIDENT_LOG", { cadence: "quarterly", unit: "minutes", target: { op: "<=", value: 120, period: "quarterly" } });
  const hit = (iso, downtime) => at(iso, { severity: "P1", downtime });
  const t = goalTarget({ spec, now: NOW, entries: [hit("2026-10-16", 95), hit("2026-11-25", 140), hit("2026-12-16", 40)] });
  assert.equal(t.line, "275 minutes, over the 120 limit");
  assert.equal(t.tone, "peach");
  assert.equal(line({ spec, entries: [hit("2026-12-16", 40)] }), "40 minutes, within the 120 limit");
});

test("defects count events, and a deliverables entry is not one", () => {
  const spec = manual("INCIDENT_LOG", { cadence: "quarterly", unit: "defects", target: { op: "<=", value: 3 } });
  assert.equal(line({ spec, entries: [at("2026-11-15", { severity: "P3" }), at("2026-12-20", { deliverables: 14 })] }), "1 defect, within the 3 limit");
  assert.equal(line({ spec, entries: [at("2026-01-02", { severity: "P3" })] }), undefined);
});

test("dates, ratings, pairs and checklists", () => {
  const log = manual("DATE_LOG", { cadence: "monthly", unit: "sessions", target: { op: ">=", value: 12 } });
  assert.equal(line({ spec: log, entries: [at("2026-11-10", "2026-11-10"), at("2026-12-08", "2026-12-08")] }), "2 of 12 sessions, 7 days left");
  const scale = manual("SCALE", { cadence: "monthly", target: { op: ">=", value: 4 } });
  assert.equal(line({ spec: scale, entries: [at("2026-12-08", 3)] }), "3, below the 4 target");
  const pair = manual("BEFORE_AFTER", { cadence: "monthly", unit: "flaky tests", target: { op: "<=", value: 5 } });
  assert.equal(line({ spec: pair, entries: [at("2026-12-08", { baseline: 23, current: 7 })] }), "7 flaky tests, over the 5 target");
  const steps = manual("MILESTONE", { cadence: "milestone" });
  const items = [{ done: true }, { done: true }, { done: false }, { done: false }];
  assert.equal(line({ spec: steps, entries: [at("2026-12-08", { items })] }), "2 of 4 steps, 7 days left");
});

test("an automatic goal reads its live number, else its last snapshot and says when", () => {
  const spec = auto("BUILD_PASS_RATE", { metric: "build_pass_rate", window: "30d", target: { op: ">=", value: 90 } });
  assert.equal(line({ spec, snapshot: { cumulative: 90, week: "W51" } }), "90% in W51, meets the 90% target");
  assert.equal(line({ spec, snapshot: { cumulative: 84, week: "W50" } }), "84% in W50, below the 90% target");
  assert.equal(line({ spec, live: { widget: "BUILD_PASS_RATE", score: 95, unit: "%" }, snapshot: { cumulative: 84 } }), "95%, meets the 90% target");
  assert.equal(line({ spec, live: { widget: "LINKAGE", score: 95 } }), undefined, "a reading of another kind is not this goal's");
  assert.equal(line({ spec }), undefined);
  const merged = auto("MERGED_COUNT", { window: "quarter", target: { op: ">=", value: 60 } });
  assert.equal(line({ spec: merged, live: { widget: "MERGED_COUNT", score: 41, unit: "" } }), "41 of 60 PRs, 7 days left");
  const turn = auto("TURNAROUND", { window: "30d", target: { op: "<=", value: 24 } });
  assert.equal(line({ spec: turn, live: { widget: "TURNAROUND", score: 0.5, unit: "d" } }), "12 hours, within the 24 target");
});

test("a scorecard says its score and its parts, once it has them", () => {
  const spec = { widget: "SCORECARD", kind: "hybrid", scorecard: { components: [] } };
  assert.equal(line({ spec }), undefined);
  assert.equal(line({ spec, live: { widget: "SCORECARD", score: 70, pass: 0, total: 1 } }), "Scores 70%, 0 of 1 measured part on target");
});

test("nothing is said without a target or an entry", () => {
  assert.equal(line({ spec: manual("COUNTER", { cadence: "weekly" }), entries: [at("2026-12-20", 1)] }), undefined);
  assert.equal(line({ spec: manual("COUNTER", { cadence: "weekly", target: { op: ">=", value: 3 } }), entries: [] }), undefined);
  assert.equal(line({ spec: null }), undefined);
  assert.equal(numericTarget({}), null);
});
