import test from "node:test";
import assert from "node:assert/strict";

import { currentReadings, gradedReadingFor, gradeNumericTier, numericReadingFor, tierRangeText } from "./grade-numeric.js";
import { SPEC_KINDS } from "@/features/goal-specs";

const SCALE = {
  direction: "higher",
  achieved: 30,
  overAchieved: 45,
  roleModel: 60,
  unit: "merged PRs",
};

test("gradeNumericTier ranks against thresholds in both directions", () => {
  assert.equal(gradeNumericTier(29, SCALE).tier, "not_achieved");
  assert.equal(gradeNumericTier(30, SCALE).tier, "achieved");
  assert.equal(gradeNumericTier(45, SCALE).tier, "over_achieved");
  assert.equal(gradeNumericTier(61, SCALE).tier, "role_model");

  const lower = { direction: "lower", achieved: 5, unit: "days" };
  assert.equal(gradeNumericTier(4, lower).tier, "achieved");
  assert.equal(gradeNumericTier(6, lower).tier, "not_achieved");
});

// The frozen-tier regression: AUTO readings always carry a numeric
// weekContribution (0 included), so with weekContribution first the
// cumulative was NEVER reached — a dev with 41 merged this quarter but 2
// this week graded "not achieved" against a ≥30 target. Cumulative wins.
test("numericReadingFor prefers the window cumulative over this week's contribution", () => {
  const spec = {
    widget: SPEC_KINDS.MERGED_COUNT,
    source: { metric: "merged_count" },
  };
  const reading = { weekContribution: 2, cumulative: 41 };

  const got = numericReadingFor(spec, [], reading);
  assert.equal(got.value, 41);
  assert.equal(gradeNumericTier(got.value, SCALE).tier, "achieved");
});

test("numericReadingFor still falls back when cumulative is absent", () => {
  const spec = {
    widget: SPEC_KINDS.MERGED_COUNT,
    source: { metric: "merged_count" },
  };
  assert.equal(
    numericReadingFor(spec, [], { weekContribution: 7 }).value,
    7,
  );
  assert.equal(numericReadingFor(spec, [], { value: 3 }).value, 3);
  assert.equal(numericReadingFor(spec, [], {}), null);
  assert.equal(numericReadingFor(spec, [], null), null);
});

test("numericReadingFor manual kinds are unaffected", () => {
  const counter = { widget: SPEC_KINDS.COUNTER, manual: { unit: "docs" } };
  assert.deepEqual(
    numericReadingFor(counter, [{ value: 2 }, { value: 3 }], null),
    { value: 5, unit: "docs" },
  );
});

test("a quarterly goal is never graded on last quarter's reading", () => {
  const now = new Date(2027, 0, 10).getTime();
  const spec = { widget: SPEC_KINDS.DEFECT_RATE };
  const old = { cadenceWindow: "2026-Q4", cumulative: 4 };
  const fresh = { cadenceWindow: "2027-Q1", cumulative: 6 };
  const live = (label, over) => ({ widget: SPEC_KINDS.DEFECT_RATE, provenance: { window: label }, ...over });
  assert.deepEqual(currentReadings(spec, null, old, now), { live: null, snapshot: null });
  assert.equal(currentReadings(spec, null, fresh, now).snapshot, fresh);
  assert.equal(currentReadings(spec, live("Q4 2026", { score: 4 }), fresh, now).live, null);
  assert.equal(currentReadings(spec, live("Q1 2027"), fresh, now).snapshot, null, "no number yet is an answer");
  assert.equal(currentReadings({ widget: SPEC_KINDS.MERGED_COUNT }, null, old, now).snapshot, old);
});

test("every page grades the number the tile shows, not an older snapshot's", () => {
  const spec = { widget: SPEC_KINDS.MERGED_COUNT };
  const live = { widget: SPEC_KINDS.MERGED_COUNT, score: 169 };
  const snapshot = { weekContribution: 2 };
  assert.equal(gradedReadingFor(spec, [], { live, snapshot }).value, 169);
  assert.equal(gradedReadingFor(spec, [], { live: null, snapshot }).value, 2);
  assert.equal(gradedReadingFor(spec, [], { live: { ...live, incomplete: true }, snapshot }), null, "incomplete data is never graded");
  assert.equal(gradedReadingFor(spec, [], {}), null);
});

test("a ladder with only thresholds still says what each level takes", () => {
  assert.equal(tierRangeText(SCALE, "not_achieved"), "Under 30 merged PRs");
  assert.equal(tierRangeText(SCALE, "role_model"), "60 merged PRs or more");
  assert.equal(tierRangeText({ direction: "lower", achieved: 10, unit: "%" }, "achieved"), "10% or less");
  assert.equal(tierRangeText({ direction: "lower", achieved: 10, unit: "%" }, "role_model"), null);
});
