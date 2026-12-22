import test from "node:test";
import assert from "node:assert/strict";

import { aggregateWindows, buildGoalDetail, projectSpec } from "./goal-detail.js";

const FINAL = {
  notAchieved: "f-na",
  achieved: "f-a",
  overAchieved: "f-oa",
  roleModel: "f-rm",
};
const CADENCE = {
  notAchieved: "c-na",
  achieved: "c-a",
  overAchieved: "c-oa",
  roleModel: "c-rm",
};

test("only tiers: cadenceTiers mirrors tiers and flags fallback", () => {
  const p = projectSpec({ widget: "COUNTER", tiers: FINAL });
  assert.ok(p?.tiers);
  assert.equal(p.tiers[1]?.criterion, "f-a");
  assert.deepEqual(p.cadenceTiers, p.tiers);
  assert.equal(p.cadenceFallback, true);
});

test("both ladders: distinct projections, no fallback", () => {
  const p = projectSpec({ widget: "COUNTER", tiers: FINAL, cadenceTiers: CADENCE });
  assert.equal(p?.tiers?.[1]?.criterion, "f-a");
  assert.equal(p?.cadenceTiers?.[1]?.criterion, "c-a");
  assert.equal(p?.cadenceFallback, false);
});

test("neither ladder: both null, no fallback", () => {
  const p = projectSpec({ widget: "COUNTER" });
  assert.equal(p?.tiers, null);
  assert.equal(p?.cadenceTiers, null);
  assert.equal(p?.cadenceFallback, false);
});

test("aggregateWindows leaves out entries logged for a replaced plan's periods", () => {
  const spec = { widget: "COMPOSED", composed: { cadence: "weekly", cycleStart: "2026-07-01", cycleEnd: "2026-07-18" } };
  const at = (day: string, periodKey: string) => ({ ts: Date.parse(`${day}T12:00:00Z`), value: { periodKey, values: { done: true } } });
  const rows = aggregateWindows({
    spec,
    entries: [at("2026-07-16", "2026-07"), at("2026-07-15", "2026-W3"), at("2026-07-02", "2026-W1")],
    now: Date.parse("2026-12-21T12:00:00Z"),
  });
  assert.deepEqual(rows?.map((r) => [r.key, r.entries]), [["2026-W3", 1], ["2026-W1", 1]]);
});

test("projectSpec reports a delegated goal only while it is delegated", () => {
  assert.deepEqual(projectSpec({ widget: "COUNTER", delegated: { delegated: true } })?.delegated, { judge: null, note: null });
  assert.equal(projectSpec({ widget: "COUNTER", delegated: { delegated: false } })?.delegated, null);
});

test("a delegated goal hides the old AI grade from its owner, not from the manager", () => {
  const args = {
    l2: { id: "g1", code: "", title: "Restore", category: "" },
    l1: null,
    spec: { widget: "COUNTER", delegated: { delegated: true } },
    aiVerdict: {
      verdict: { tier: "not_achieved" as const, reasoning: "No data", confidence: "low" as const },
      gradedAt: new Date("2026-12-22T00:00:00Z"),
    },
    managerVerdict: null,
    inputs: [],
    totalEntryCount: 0,
  };
  assert.equal(buildGoalDetail({ ...args, owner: { contextComplete: true } }).ai, null);
  assert.equal(buildGoalDetail(args).ai?.tier, "not_achieved");
  assert.equal(buildGoalDetail({ ...args, spec: { widget: "COUNTER" }, owner: { contextComplete: true } }).ai?.tier, "not_achieved");
});
