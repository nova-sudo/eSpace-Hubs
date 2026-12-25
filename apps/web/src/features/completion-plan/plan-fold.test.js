import assert from "node:assert/strict";
import test from "node:test";
import { answerTarget, besideNamed, foldRows, namedActions } from "./plan-fold.js";
import { buildTimeline } from "./plan-timeline.js";

const TODAY = "2026-11-10"; // a Tuesday
const act = (id, due, done = false) => ({ id, title: `Do ${id}`, due, done });
const goal = (...actions) => ({ goalId: "g", title: "Goal", tier: "achieved", actions });
const G = [goal(act("d1", "2026-10-28", true), act("d2", "2026-11-02", true), act("late", "2026-11-08"), act("x", "2026-11-12"),
  act("y", "2026-11-13"), act("run", "2026-11-18"), act("none", null), act("last", "2026-12-31"))];
const fold = (named, { opened = [], goals = G, ...options } = {}) => foldRows(buildTimeline(goals, TODAY, options), new Set(named), new Set(opened), TODAY);
const say = (entries) => entries.map((e) => (e.kind === "fold" ? `~ ${e.line}` : e.key));

test("rows between the named ones fold, in order, and today stays", () => {
  assert.deepEqual(say(fold(["late", "run"])), ["~ 2 done · Oct 28 – Nov 2", "2026-11-08", "today", "~ 2 more actions · Nov 12 – 13", "2026-11-18", "~ 2 more actions · No date, Dec 31"]);
});

test("a fold says what is late in it", () => {
  const [first] = fold(["run"]);
  assert.deepEqual([first.line, first.late, first.count], ["3 more actions, 1 late · Oct 28 – Nov 8", 1, 3]);
});

test("nothing folds when nothing named is on screen", () => {
  for (const e of [fold([]), fold(["gone"]), fold(["d1"], { hideDone: true })]) assert.ok(e.every((x) => x.kind === "row"));
});

test("opening a fold shows its rows and leaves the others", () => {
  const e = fold(["late", "run"], { opened: ["2026-11-12"] });
  assert.deepEqual(say(e).slice(3, 7), ["~ 2 more actions · Nov 12 – 13", "2026-11-12", "2026-11-13", "2026-11-18"]);
  assert.deepEqual(e.filter((x) => x.kind === "fold").map((x) => x.open), [false, true, false]);
  assert.deepEqual(e.filter((x) => x.kind === "row").map((x) => x.kept), [true, true, false, false, true]);
});

test("a run with no actions in it is left as it is", () => {
  assert.deepEqual(say(fold(["x"], { goals: [goal(act("x", "2026-11-12"))] })), ["today", "2026-11-12", "end"]);
});

test("the day a move left stays, with the outline", () => {
  const ghost = { id: "run", title: "Do run", due: "2026-11-13" };
  const e = fold(["run"], { goals: [goal(act("run", "2026-11-18"))], ghost });
  assert.deepEqual(say(e), ["today", "2026-11-13", "2026-11-18", "end"]);
  assert.deepEqual([e[1].row.ghost, e[1].row.actions.length, e[1].row.done], [{ id: "run", title: "Do run" }, 0, false]);
});

test("a goal in focus names its open actions; a trend and a waiting move name none", () => {
  const goals = [{ ...G[0], goalId: "g1" }];
  assert.deepEqual([...namedActions(goals, { focus: ["g1"], actions: [], pieces: [] })], ["late", "x", "y", "run", "none", "last"]);
  assert.equal(namedActions(goals, { focus: [], actions: [], pieces: [{ kind: "weekly_trend", goalId: "g1" }], suggestion: { actionId: "x" } }).size, 0);
  assert.deepEqual([...namedActions(goals, { focus: [], actions: ["x"], pieces: [{ kind: "plan_action", actionId: "run" }] })], ["x", "run"]);
});

test("the page goes to the move, else what stands above, else the first named action", () => {
  const rows = buildTimeline(G, TODAY);
  const t = (over) => answerTarget({ move: null, focus: [], pieces: [], named: new Set(["run", "x"]), rows, ...over });
  assert.equal(t({ move: { actionId: "run" }, focus: ["g1"] }), "move");
  assert.equal(t({ focus: ["g1"] }), "answer");
  assert.equal(t({ pieces: [{ kind: "weekly_trend" }] }), "answer");
  assert.equal(t({ pieces: [{ kind: "plan_action", actionId: "run" }] }), "x");
  assert.equal(t({ named: new Set() }), null);
  // A form the person was filling in stays above, but the new answer is further down.
  const form = { pieces: [{ kind: "card", key: "card:c1" }], known: new Set(["card:c1"]) };
  assert.deepEqual([t(form), t({ ...form, focus: ["g1"] }), t({ ...form, known: new Set() }), t({ ...form, named: new Set() })], ["x", "x", "answer", null]);
});

test("on a day with a named action the others step back, folded or not", () => {
  const goals = [goal(act("x", "2026-11-12"), act("y", "2026-11-12"))];
  const beside = (named) => fold(named, { goals }).flatMap((e) => (e.row?.actions ?? []).filter((a) => besideNamed(e, a.id, new Set(named))).map((a) => a.id));
  assert.deepEqual(beside(["x"]), ["y"]);
  assert.deepEqual(beside(["gone"]), []);
});
