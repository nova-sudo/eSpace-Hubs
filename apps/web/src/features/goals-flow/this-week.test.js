import test from "node:test";
import assert from "node:assert/strict";
import { SETUP, thisWeek } from "./this-week.js";

const DAY = 86_400_000;
const today = "2026-12-25";
const now = Date.parse(`${today}T09:00:00Z`);
const win = (label, state, end = now) => ({ label, state, start: end - 7 * DAY, end });
const cycle = (...windows) => ({ cadence: "weekly", windows, currentIndex: windows.length - 1 });
const goal = (id, over = {}) => ({
  goal: { id, title: `Goal ${id}` },
  spec: { widget: "COUNTER", manual: { unit: "sessions" } },
  status: { status: "on-pace", cyc: null },
  ...over,
});
const withCycle = (id, cyc, over) => goal(id, { status: { status: "on-pace", cyc }, ...over });
const run = (o) => thisWeek({ items: [], today, now, ...o });

test("nothing to do gives nothing", () => {
  assert.deepEqual(run({ items: [goal("a"), withCycle("b", cycle(win("W52", "filled", now + DAY)))] }), []);
});

test("worst first: sent back, late, missed, due soon, open, reviews, setup", () => {
  const out = run({
    items: [
      goal("bare", { spec: null, status: { status: "unclassified" } }),
      goal("ask", { setup: SETUP.ANSWERS, status: { status: "needs-setup" } }),
      withCycle("open", cycle(win("W52", "current", now + 2 * DAY))),
      withCycle("missed", cycle(win("W50", "owed"), win("W51", "owed"), win("W52", "current", now + 2 * DAY))),
      goal("back", { setup: SETUP.REJECTED, status: { status: "needs-setup" } }),
      goal("bare2", { spec: null, status: { status: "unclassified" } }),
    ],
    plan: [{ id: "soon", title: "Soon", due: "2026-12-26" }, { id: "late", title: "Late", due: "2026-12-18" }],
    proposals: 1,
  });
  assert.deepEqual(out.map((x) => x.key), ["goal:back", "plan:late", "goal:missed", "plan:soon", "goal:open", "proposals", "setup:6", "setup:7"]);
  assert.equal(out[1].detail, "In your plan, 7 days late");
  assert.equal(out[2].detail, "2 weeks with nothing logged, since W50");
  assert.equal(out[3].detail, "In your plan, due tomorrow");
  assert.equal(out[4].detail, "This week: nothing logged, 2 days left");
  assert.equal(out[7].title, "2 goals have no tracker yet");
  assert.deepEqual(out[7].to, { classify: true });
});

test("only a plain count in an open period can be logged from here", () => {
  const open = cycle(win("W52", "current", now + DAY));
  const [item] = run({ items: [withCycle("a", open)] });
  assert.deepEqual(item.log, { goalId: "a", unit: "sessions", keeps: false });
  assert.equal(run({ items: [withCycle("a", open, { spec: { widget: "FREE_TEXT", manual: {} } })] })[0].log, null);
  // Which week it is for has to be chosen on the goal's page.
  assert.equal(run({ items: [withCycle("a", cycle(win("W51", "owed"), win("W52", "current", now + DAY)))] })[0].log, undefined);
});

test("a period filled only in part, and a scorecard's missed parts, still ask", () => {
  const cyc = cycle({ ...win("W52", "filled", now + DAY), key: "w52" });
  const partly = new Map([["w52", { done: 1, total: 3, unit: "items" }]]);
  const card = goal("card", { status: { status: "behind", cyc: null, logged: { done: 1, due: 3, owed: 2 } } });
  const out = run({ items: [goal("a", { status: { status: "on-pace", cyc, partly } }), card] });
  assert.deepEqual(out.map((x) => x.detail), ["2 check-ins with nothing logged", "This week: partly filled, 1 of 3 items, 1 day left"]);
  assert.equal(out[1].log, null);
});

test("a period that stays open for longer than a week can wait", () => {
  assert.deepEqual(run({ items: [withCycle("a", cycle(win("Q1", "current", now + 20 * DAY)))] }), []);
});

test("goals that measure themselves, or wait for someone else, ask for nothing", () => {
  assert.deepEqual(
    run({ items: [goal("auto", { status: { status: "behind", auto: true, cyc: null } }), goal("waits", { status: { status: "needs-setup" } })] }),
    [],
  );
});

test("a goal whose suggestion waits for review isn't also listed as having no tracker", () => {
  const items = [goal("a", { spec: null, status: { status: "unclassified" } })];
  assert.deepEqual(run({ items, proposals: 1 }).map((x) => x.key), ["proposals"]);
  assert.deepEqual(run({ items }).map((x) => [x.title, x.detail]), [["Goal a", "Has no tracker yet"]]);
});
