import test from "node:test";
import assert from "node:assert/strict";
import { firstSteps } from "./first-steps.js";

const NEW = { goals: 0, trackers: 0, manual: 0, logged: false, connected: false };
const open = (o) => firstSteps({ ...NEW, ...o })?.filter((s) => !s.done).map((s) => s.key) ?? null;

test("a new user starts with goals, and later steps wait for the ones before", () => {
  const steps = firstSteps(NEW);
  assert.deepEqual(steps.map((s) => s.key), ["goals", "trackers", "tools", "entry"]);
  assert.deepEqual(steps.map((s) => s.to), [{ goals: true }, null, { tools: true }, null]);
});

test("steps are done from what is really there", () => {
  assert.deepEqual(open({ goals: 3 }), ["trackers", "tools", "entry"]);
  assert.deepEqual(open({ goals: 3, trackers: 1, manual: 1, connected: true }), ["entry"]);
  assert.deepEqual(firstSteps({ ...NEW, goals: 3, trackers: 1, manual: 1, firstGoalId: "g" }).at(-1).to, { goalId: "g" });
});

test("suggestions that wait for a review are where trackers come from", () => {
  const step = firstSteps({ ...NEW, goals: 3, proposals: 2 })[1];
  assert.equal(step.detail, "2 suggestions wait for your review");
  assert.deepEqual(step.to, { proposals: true });
});

test("it is over once the rest is done, tools or not", () => {
  assert.equal(open({ goals: 1, trackers: 1, manual: 1, logged: true }), null);
  assert.equal(open({ goals: 1, trackers: 1, manual: 0 }), null);
});
