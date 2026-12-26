import test from "node:test";
import assert from "node:assert/strict";
import { goalStatus, GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { measuredLine, noticedLines, standsLine, toFillLine, unitOf, weightLine, windowDates } from "./goal-copy.js";
import { keepOwed, openPeriods, periodStateLabel } from "./period-stack.js";
import { chartMax, chartPoints, chartTarget, shortWindow } from "./chart-points.js";
import { goalsRouteTarget } from "./goals-route-target.js";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1);
const weeks = (...states) => ({
  mode: "heatmap",
  cadence: "weekly",
  currentIndex: states.indexOf("current"),
  windows: states.map((state, i) => ({
    key: `2026-W${40 + i}`, label: `W${40 + i}`, state, start: T0 + i * 7 * DAY, end: T0 + (i + 1) * 7 * DAY,
  })),
});
const statusOf = (cyc) => ({ ...goalStatus({ hasTracker: true, cycle: cyc, cadence: "weekly" }), cyc });

test("a goal says how much is logged and how much is still to fill", () => {
  const cyc = weeks("filled", "filled", "owed", "current", "future");
  assert.equal(standsLine({ spec: {}, status: statusOf(cyc) }), "2 of 3 weeks logged. 1 still to fill.");
  assert.equal(toFillLine(cyc), "1 week to fill");
  const open = weeks("filled", "current");
  assert.equal(toFillLine(open, { now: open.windows[1].end - 2 * DAY }), "W41 is open, 2 days left");
  assert.equal(toFillLine(weeks("filled", "filled")), "Nothing to fill right now");
  // The open period has an entry, but its number can still grow to the target.
  const logged = { ...weeks("filled", "filled"), currentIndex: 1 };
  const target = { have: 4, need: 6, short: 2, adds: true, verdict: "behind", unit: " sessions", daysLeft: 7 };
  assert.equal(toFillLine(logged, { target }), "W41 is open: 2 more to reach 6");
  assert.equal(toFillLine(logged, { target: { ...target, short: 0, verdict: "met" } }), "Nothing to fill right now");
  assert.equal(toFillLine(logged, { target: { ...target, verdict: "over_limit" } }), "Nothing to fill right now");
  assert.equal(toFillLine(logged, { target: { ...target, verdict: "missed" } }), "Nothing to fill right now");
  assert.equal(toFillLine(logged, { target: { ...target, adds: false } }), "Nothing to fill right now");
  assert.equal(toFillLine({ ...weeks("filled", "settled"), currentIndex: 1 }, { target }), "Nothing to fill right now");
  assert.equal(standsLine({ spec: {}, status: statusOf(weeks("current")) }), "Nothing due yet.");
});

test("a goal without a working tracker says so", () => {
  const none = goalStatus({ hasTracker: false });
  assert.match(standsLine({ spec: null, status: none }), /no tracker yet/);
  assert.match(standsLine({ spec: null, invalidSpec: true, status: none }), /no longer passes validation/);
  const setup = goalStatus({ hasTracker: true, ready: false });
  assert.equal(standsLine({ spec: {}, status: setup }, { hint: "Answer the questions." }), "Answer the questions.");
});

test("an auto-tracked goal with unfinished setup says what is missing, not that there is nothing to do", () => {
  const status = { status: GOAL_STATUS.AUTO, auto: true };
  const spec = { widget: "RESTORE_TIME", source: { environments: [{ provider: "github", repo: "acme/api", environment: "Production" }] } };
  assert.match(standsLine({ spec, status }), /Still needed: Add the runbook link for .*Production/);
});

test("an auto-tracked goal reads its last snapshot, and never invents a number", () => {
  const status = { status: GOAL_STATUS.AUTO, auto: true };
  const spec = { widget: "FIRST_PASS_RATE", tierScale: { unit: "%" } };
  assert.equal(standsLine({ spec, status }, { reading: { cumulative: 91.26, week: "W42" } }), "Last snapshot read 91.3% in W42. Nothing to log.");
  assert.equal(standsLine({ spec, status }, { reading: { cumulative: null } }), "Measured from your connected tools. Nothing to log.");
  assert.equal(measuredLine(spec, null), "Read from your connected tools. You don't log anything.");
  assert.equal(measuredLine({ widget: "COMPOSED" }, "weekly"), "You log it yourself, once a week.");
});

test("what stands out names the missed windows and the open one", () => {
  const cyc = weeks("filled", "owed", "owed", "current");
  const now = cyc.windows[3].start + DAY;
  assert.deepEqual(noticedLines({ status: statusOf(cyc), goal: {}, now }), [
    "W41 to W42 ended with nothing logged.",
    "This week (W43) is still open, 6 days left.",
  ]);
  const gap = weeks("owed", "filled", "owed");
  assert.match(noticedLines({ status: statusOf(gap), goal: {}, now })[0], /^2 ended with nothing logged, the first is W40/);
});

test("the number against the target is its own sentence, before the logging one", () => {
  const cyc = weeks("filled", "filled");
  const target = { line: "275 minutes, over the 120 limit", verdict: "over_limit", short: 155, unit: " minutes", adds: true };
  const status = { ...statusOf(cyc), target };
  assert.equal(standsLine({ spec: {}, status }), "275 minutes, over the 120 limit. 2 of 2 weeks logged.");
  assert.equal(noticedLines({ status, goal: {} })[0], "That is 155 over, and it won't go down before the period ends.");
  const behind = { ...status, target: { line: "x", verdict: "behind", short: 2, unit: " sessions", adds: true, daysLeft: 7 } };
  assert.equal(noticedLines({ status: behind, goal: {} })[0], "2 more in 7 days reaches the target.");
  const steps = { status: "on-pace", steps: { done: 2, total: 4 }, target: { line: "2 of 4 steps" } };
  assert.equal(standsLine({ spec: {}, status: steps }), "2 of 4 steps.");
});

test("a goal whose tool isn't connected says what to connect", () => {
  const status = { status: GOAL_STATUS.AUTO, auto: true, missing: { label: "GitHub", partial: false } };
  const spec = { widget: "LINKAGE" };
  assert.equal(standsLine({ spec, status }), "Connect GitHub to measure this goal.");
  assert.equal(standsLine({ spec, status }, { reading: { cumulative: 90, week: "W51" } }), "Last snapshot read 90% in W51. Connect GitHub to keep reading this goal.");
  assert.equal(measuredLine(spec, null, status.missing), "Read from GitHub once connected. You don't log anything.");
});

test("a period with only part of it filled says so", () => {
  const cyc = weeks("filled", "filled");
  cyc.currentIndex = 1;
  const partly = new Map([["2026-W41", { done: 1, total: 3, unit: "items" }]]);
  assert.equal(toFillLine(cyc, { partly }), "W41 is partly filled, 1 of 3 items");
  assert.equal(standsLine({ spec: {}, status: { ...statusOf(cyc), partly } }), "2 of 2 weeks logged, 1 only partly filled.");
  assert.equal(noticedLines({ status: { ...statusOf(cyc), partly }, goal: {} })[0], "W41 is partly filled, 1 of 3 items.");
});

test("weight and dates", () => {
  assert.equal(weightLine({ weightage: 20, dueDate: "2026-12-31" }), "Goal weight 20% · due 31 Dec 2026");
  assert.equal(weightLine({}), null);
  assert.equal(windowDates({ start: Date.UTC(2026, 10, 22), end: Date.UTC(2026, 10, 29) }), "22 to 28 Nov");
  assert.equal(windowDates({ start: Date.UTC(2026, 10, 29), end: Date.UTC(2026, 11, 6) }), "29 Nov to 5 Dec");
});

test("a period stays open after its first keystroke marks it logged", () => {
  const before = weeks("filled", "owed", "owed", "current");
  const kept = keepOwed(new Set(), before.windows);
  assert.deepEqual([...kept], ["2026-W41", "2026-W42"]);
  assert.equal(keepOwed(kept, before.windows), kept);
  const after = weeks("filled", "filled", "owed", "current");
  assert.deepEqual(openPeriods(after.windows, kept, 3).map((p) => p.index), [1, 2]);
  assert.equal(periodStateLabel("filled"), "Logged entry");
});

test("the current and future windows never open in the stack", () => {
  const cyc = weeks("owed", "current", "future");
  const all = new Set(cyc.windows.map((w) => w.key));
  assert.deepEqual(openPeriods(cyc.windows, all, 1).map((p) => p.window.label), ["W40"]);
});

test("the chart draws windows oldest first, and weeks when windows are too few", () => {
  const windows = ["2026-10", "2026-09", "2026-08"].map((k, i) => ({ cadenceWindow: k, reading: { cumulative: i } }));
  assert.deepEqual(chartPoints(windows, [], "g").map((p) => p.label), ["Aug", "Sep", "Oct"]);
  const snaps = ["W42-2026", "W41-2026", "W40-2026"].map((week, i) => ({ week, goalReadings: { g: { cumulative: 90 + i } } }));
  assert.deepEqual(
    chartPoints([{ cadenceWindow: "2026-Q4", reading: { cumulative: 5 } }], snaps, "g").map((p) => `${p.label}:${p.value}`),
    ["W40:92", "W41:91", "W42:90"],
  );
  assert.deepEqual(chartPoints([{ cadenceWindow: "2026-Q4", reading: { cumulative: null } }], [], "g"), []);
  assert.equal(shortWindow("2026-Q3"), "Q3");
});

test("the target line is the tracker's target, else its first level", () => {
  assert.deepEqual(chartTarget({ source: { target: { op: ">=", value: 85 } } }), { value: 85, op: ">=" });
  assert.deepEqual(chartTarget({ tierScale: { achieved: 10, direction: "lower" } }), { value: 10, op: "<=" });
  assert.equal(chartTarget({}), null);
  assert.ok(chartMax([{ value: 40 }], { value: 85 }) > 85);
});

test("old links to /goals still say where to go", () => {
  const at = (qs) => goalsRouteTarget(new URLSearchParams(qs));
  assert.deepEqual(at("goal=abc&view=board"), { goalId: "abc" });
  assert.deepEqual(at("from=checkin"), { owed: true });
  assert.deepEqual(at("view=timeline"), { view: "timeline" });
  assert.deepEqual(at("view=map"), { home: true });
  assert.deepEqual(at("view=focus"), { home: true });
  assert.deepEqual(at(""), { view: "board" });
});

test("a share is a percentage even when its tracker names no unit, a count is not", () => {
  assert.equal(unitOf({ widget: "BUILD_PASS_RATE" }), "%");
  assert.equal(unitOf({ widget: "LABEL_SHARE", source: { labelMode: "count" } }), "");
  assert.equal(unitOf({ widget: "MERGED_COUNT" }), "");
  assert.equal(unitOf({ widget: "COUNTER", manual: { unit: "talks" } }), " talks");
});
