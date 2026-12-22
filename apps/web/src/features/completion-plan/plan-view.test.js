import assert from "node:assert/strict";
import test from "node:test";
import { needsLevels, planCounts, planView } from "./plan-view.js";

const page = (over = {}) => ({ status: "none", version: null, goals: [], candidates: [], unplannable: [], ...over });
const goal = (...done) => ({ goalId: "a", title: "A", tier: "achieved", actions: done.map((d, i) => ({ id: `x${i}`, title: "t", due: null, done: d })) });
const candidate = { goalId: "c", title: "C", current: null, dueDate: null, targets: [{ tier: "achieved", criterion: "One" }] };
const stuck = (goalId, reason) => ({ goalId, title: goalId, reason });

test("a saved plan opens the checklist", () => {
  assert.equal(planView({ data: page({ status: "active", goals: [goal(false)], candidates: [candidate] }) }), "checklist");
});

test("no plan opens choosing targets", () => {
  assert.equal(planView({ data: page({ candidates: [candidate], unplannable: [stuck("b", "no_levels")] }) }), "targets");
});

test("a draft from the chat is carried on, not started over", () => {
  assert.equal(planView({ data: page({ status: "draft", goals: [goal(false)], candidates: [candidate] }) }), "draft");
});

test("no goals at all says so", () => {
  assert.equal(planView({ data: page() }), "no-goals");
});

test("goals without levels ask for trackers, even beside one at the top", () => {
  assert.equal(planView({ data: page({ unplannable: [stuck("b", "no_levels"), stuck("t", "top_tier")] }) }), "needs-levels");
});

test("every goal at its top tier has nothing left to aim for", () => {
  assert.equal(planView({ data: page({ unplannable: [stuck("t", "top_tier")] }) }), "top-tier");
});

test("a failed first load is an error, never an empty plan", () => {
  assert.equal(planView({ error: { message: "x" } }), "error");
});

test("a failed refresh keeps showing the plan already loaded", () => {
  assert.equal(planView({ data: page({ status: "active", goals: [goal(false)] }), error: { message: "x" } }), "checklist");
});

test("nothing yet is loading", () => {
  assert.equal(planView({}), "loading");
});

test("counts cover every goal's actions", () => {
  assert.deepEqual(planCounts([goal(true, false), goal(true)]), { done: 2, total: 3 });
});

test("only goals without levels are listed as needing a tracker", () => {
  assert.deepEqual(needsLevels(page({ unplannable: [stuck("b", "no_levels"), stuck("t", "top_tier")] })).map((g) => g.goalId), ["b"]);
  assert.deepEqual(needsLevels(undefined), []);
});
