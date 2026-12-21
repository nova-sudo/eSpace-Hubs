/**
 * The classifier's reply → spec step repairs two shapes that pass validation
 * but break an automatic tracker: `hybrid` on a widget with nowhere to log,
 * and `untrackable` on a tracker that runs. Driven through
 * specEventFromBuffer, so what the model said and what the user gets are
 * both visible.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { sharedGoalStatus } from "../../manager/goal-health.js";
import { ANALYSIS } from "./events.js";
import { SYSTEM_PROMPT, specEventFromBuffer } from "./goal-prompt.js";

const goal = { id: "g1", title: "Quality", kind: "L2" as const };

function classify(reply: Record<string, unknown>): Record<string, any> {
  const ev = specEventFromBuffer(goal, JSON.stringify(reply));
  assert.equal(ev.type, ANALYSIS.GOAL_CLASSIFIED, JSON.stringify(ev.payload));
  return (ev.payload as { spec: Record<string, any> }).spec;
}

const boardStatus = (spec: Record<string, unknown>) =>
  sharedGoalStatus({
    spec,
    readiness: "ready",
    entryTs: [],
    lockedKeys: new Set(),
    createdAt: new Date("2026-01-01T12:00:00Z"),
    hireDate: null,
    tier: null,
    now: Date.parse("2026-09-29T12:00:00Z"),
  }).label;

const defectSource = {
  provider: "combined",
  metric: "defect_rate",
  window: "quarter",
  target: { op: "<=", value: 10 },
};
const scale = { unit: "%", direction: "lower", achieved: 10, overAchieved: 5, roleModel: 2 };

test("a hybrid DEFECT_RATE becomes automatic, and says what it doesn't track", () => {
  const spec = classify({
    kind: "hybrid",
    widget: "DEFECT_RATE",
    reasoning: "Defects are traced from later fixes.",
    source: defectSource,
    manual: { prompt: "Which preventive actions did you take?", cadence: "quarterly" },
    tierScale: scale,
  });
  assert.equal(spec.kind, "auto");
  assert.equal(spec.manual, null);
  assert.deepEqual(spec.source, defectSource);
  assert.match(spec.reasoning, /^Defects are traced from later fixes\. Not tracked here: "Which preventive actions/);
  // The number alone no longer covers the goal, so it must not hand out tiers.
  assert.equal(spec.tierScale, undefined);
  assert.equal(boardStatus(spec), "Auto-tracked");
});

test("hybrid is dropped from any other automatic widget, even with a broken manual half", () => {
  const spec = classify({
    kind: "hybrid",
    widget: "MERGED_COUNT",
    source: { provider: "combined", metric: "merged_count", window: "30d" },
    manual: null,
  });
  assert.equal(spec.kind, "auto");
  assert.equal(spec.manual, null);
});

test("a plain automatic spec is left alone", () => {
  const spec = classify({
    kind: "auto",
    widget: "DEFECT_RATE",
    reasoning: "Traced from later fixes.",
    source: defectSource,
    tierScale: scale,
  });
  assert.equal(spec.reasoning, "Traced from later fixes.");
  assert.deepEqual(spec.tierScale, scale);
});

const shareSource = { provider: "combined", metric: "assisted_share", window: "quarter", target: { op: ">=", value: 70 } };
const shareScale = { unit: "%", direction: "higher", achieved: 70, overAchieved: 85, roleModel: 95 };
const shareSpec = (tiers: Record<string, string | null> | null) =>
  classify({ kind: "auto", widget: "ASSISTED_SHARE", source: shareSource, tiers, tierScale: shareScale });

test("a tier that asks for more than the number drops the scale", () => {
  const plain = { notAchieved: "<70% assisted PRs", achieved: "≥70% assisted PRs", overAchieved: "≥85%", roleModel: "≥95%" };
  // The live reply that would have graded 95% as role model on its own.
  const live = shareSpec({
    notAchieved: "Less than 70% of your merged PRs this quarter show agentic-tool assistance, or no baseline/actuals are documented.",
    achieved: "At least 70% of your merged PRs this quarter are agentic-assisted, with savings reviewed in retrospectives.",
    overAchieved: "At least 85% assisted share sustained, with quality (defect rate / rework) held stable or improved.",
    roleModel: "At least 95% assisted share sustained across quarters, with gains validated externally.",
  });
  assert.equal(live.tierScale, undefined);
  assert.match(live.tiers.achieved, /savings reviewed/);
  // One tier is enough, and it needn't be joined with "and".
  for (const roleModel of [
    "≥95% across consecutive quarters",
    "≥95% and savings documented",
    "≥95% (validated by a client)",
    "≥95%; a second team adopted it",
    "≥95%. Savings reviewed, hours are not measured.",
    "≥95% مع توثيق الساعات",
  ]) {
    assert.equal(shareSpec({ ...plain, roleModel }).tierScale, undefined, roleModel);
  }
});

test("tiers that only state the number keep the scale", () => {
  for (const tiers of [
    null,
    { notAchieved: "<70% assisted PRs", achieved: "≥70% assisted PRs", overAchieved: "≥85%", roleModel: null },
    {
      notAchieved: "Less than 70% of your merged PRs this quarter are AI-assisted.",
      achieved: "At least 70% of your merged PRs are made with an AI assistant.",
      overAchieved: "Between 85% and 95% assisted share.",
      roleModel: "95% or more of merged PRs carry an assistant label.",
    },
    {
      // A disclaimer isn't a condition.
      notAchieved: "Less than 70% of my merged PRs this quarter are AI-assisted.",
      achieved: "At least 70% of my merged PRs this quarter are AI-assisted. Hours saved are not measured.",
      overAchieved: "At least 85% of my merged PRs this quarter are AI-assisted. Hours saved are not measured.",
      roleModel: "At least 95% of my merged PRs this quarter are AI-assisted. Hours saved are not measured.",
    },
  ]) {
    assert.deepEqual(shareSpec(tiers).tierScale, shareScale, JSON.stringify(tiers));
  }
  const defects = classify({
    kind: "auto",
    widget: "DEFECT_RATE",
    source: defectSource,
    tiers: {
      notAchieved: ">10% post-delivery defect rate",
      achieved: "≤10% post-delivery defects per quarter",
      overAchieved: "≤5% post-delivery defects",
      roleModel: "≤2% of merged PRs needed a later fix",
    },
    tierScale: scale,
  });
  assert.deepEqual(defects.tierScale, scale);
});

test("SCORECARD keeps hybrid when a component is manual", () => {
  const spec = classify({
    kind: "hybrid",
    widget: "SCORECARD",
    scorecard: {
      aggregate: "weighted",
      components: [
        { label: "Defects", weight: 60, widget: "DEFECT_RATE", kind: "auto", source: defectSource, manual: null },
        {
          label: "Mentoring",
          weight: 40,
          widget: "COUNTER",
          kind: "manual",
          source: null,
          manual: { prompt: "Hours?", cadence: "weekly" },
        },
      ],
    },
  });
  assert.equal(spec.kind, "hybrid");
  assert.equal(spec.scorecard.components[1].manual.prompt, "Hours?");
});

test("an ASSISTED_SHARE parked over hours saved is tracked, with the reason in text", () => {
  const source = { provider: "github", metric: "assisted_share", window: "quarter", target: { op: ">=", value: 60 } };
  const spec = classify({
    kind: "auto",
    widget: "ASSISTED_SHARE",
    reasoning: "Read from your merged PRs.",
    source,
    untrackable: { reason: "Hours saved are not measured" },
  });
  assert.equal(spec.untrackable, null);
  assert.deepEqual(spec.source, source);
  assert.equal(spec.reasoning, "Read from your merged PRs. Limitation: Hours saved are not measured.");
  assert.equal(boardStatus(spec), "Auto-tracked");
});

test("a parked tracker with no usable source gets the catalogue default", () => {
  for (const [widget, metric, target] of [
    ["ASSISTED_SHARE", "assisted_share", { op: ">=", value: 70 }],
    ["DEFECT_RATE", "defect_rate", { op: "<=", value: 10 }],
    ["RESTORE_TIME", "restore_time", { op: "<=", value: 120 }],
  ] as const) {
    for (const source of [null, { provider: "combined", metric, window: "year" }]) {
      const spec = classify({ kind: "manual", widget, source, untrackable: { reason: "Part of it is not measured." } });
      assert.equal(spec.kind, "auto");
      assert.equal(spec.untrackable, null);
      assert.deepEqual(spec.source, { provider: "combined", metric, window: "quarter", target });
    }
  }
});

test("a goal that really can't be tracked stays parked", () => {
  const morale = classify({
    kind: "manual",
    widget: "SCALE",
    untrackable: { reason: "No signal for team morale." },
  });
  assert.equal(morale.untrackable.reason, "No signal for team morale.");
  const ci = classify({
    kind: "auto",
    widget: "BUILD_PASS_RATE",
    source: null,
    untrackable: { reason: "No CI is connected." },
  });
  assert.equal(ci.untrackable.reason, "No CI is connected.");
});

test("the prompt no longer offers hybrid outside SCORECARD", () => {
  assert.doesNotMatch(SYSTEM_PROMPT, /widget must be one of the 14 data-source/);
  assert.match(SYSTEM_PROMPT, /"hybrid" is ONLY valid for SCORECARD/);
});
