import assert from "node:assert/strict";
import test from "node:test";
import { buildTimeline, dayLabel, nextLine, progressBlocks, relativeDay, timelineSummary } from "./plan-timeline.js";

const TODAY = "2026-11-10"; // a Tuesday
const act = (id, due, done = false) => ({ id, title: `Do ${id}`, due, done });
const goal = (...actions) => ({ goalId: "g", title: "Goal", tier: "achieved", actions });
const shape = (goals, today = TODAY, options) => buildTimeline(goals, today, options).map((r) => [r.key, r.actions.map((a) => a.id)]);
const row = (goals, key, today = TODAY) => buildTimeline(goals, today).find((r) => r.key === key);

test("an empty plan still runs from today to the end of the cycle", () => {
  assert.deepEqual(shape([]), [["today", []], ["end", []]]);
  assert.equal(row([], "end").label, "Dec 31");
  assert.equal(row([], "today").note, "Nov 10");
});

test("late actions are above today, days ahead below, across goals", () => {
  assert.deepEqual(shape([
    goal(act("tomorrow", "2026-11-11"), act("late", "2026-11-08")),
    goal(act("today", TODAY), act("last", "2026-12-31"), act("late2", "2026-11-08")),
  ]), [["2026-11-08", ["late", "late2"]], ["today", ["today"]], ["2026-11-11", ["tomorrow"]], ["end", ["last"]]]);
});

test("a row counts its late actions, and is done only when all of it is", () => {
  const goals = [goal(act("a", "2026-11-08", true), act("b", "2026-11-08"), act("c", "2026-11-11", true))];
  assert.deepEqual([row(goals, "2026-11-08").late, row(goals, "2026-11-08").done], [1, false]);
  assert.deepEqual([row(goals, "2026-11-11").late, row(goals, "2026-11-11").done], [0, true]);
  assert.equal(row(goals, "end").done, false);
});

test("days more than two weeks back share one row, soonest first", () => {
  const goals = [goal(act("b", "2026-10-26"), act("a", "2026-09-02", true), act("edge", "2026-10-27"))];
  assert.deepEqual(shape(goals).slice(0, 2), [["earlier", ["a", "b"]], ["2026-10-27", ["edge"]]]);
  assert.equal(row(goals, "earlier").note, "Sep 2 – Oct 26");
});

test("days up to the end of next week have their own row, then a row is a week", () => {
  const goals = [goal(act("sat", "2026-11-21"), act("sun", "2026-11-22"), act("thu", "2026-11-26"), act("next", "2026-11-29"))];
  assert.deepEqual(shape(goals), [
    ["today", []], ["2026-11-21", ["sat"]], ["ahead-2026-11-22", ["sun", "thu"]], ["ahead-2026-11-29", ["next"]], ["end", []],
  ]);
  assert.equal(row(goals, "ahead-2026-11-22").label, "Nov 22 – 28");
  assert.equal(row(goals, "ahead-2026-11-22").note, "In 2 weeks");
  assert.equal(row(goals, "ahead-2026-11-29").label, "Nov 29 – Dec 5");
});

test("the end of the cycle cuts its week in two", () => {
  const goals = [goal(act("after", "2027-01-02"), act("end", "2026-12-31"), act("before", "2026-12-29"))];
  assert.deepEqual(shape(goals), [["today", []], ["ahead-2026-12-27", ["before"]], ["end", ["end"]], ["after-2027-01-01", ["after"]]]);
  assert.equal(row(goals, "ahead-2026-12-27").label, "Dec 27 – 30");
  assert.equal(row(goals, "after-2027-01-01").label, "Jan 1 – 2, 2027");
});

test("near the end of the cycle, a day after it still comes after it", () => {
  assert.deepEqual(shape([goal(act("a", "2027-01-01"), act("b", "2026-12-28"))], "2026-12-24"),
    [["today", []], ["2026-12-28", ["b"]], ["end", []], ["2027-01-01", ["a"]]]);
});

test("on the last day, today is the end of the cycle", () => {
  const goals = [goal(act("a", "2026-12-31"))];
  assert.deepEqual(shape(goals, "2026-12-31"), [["today", ["a"]]]);
  assert.equal(row(goals, "today", "2026-12-31").note, "The cycle closes");
});

test("actions without a date come just before the cycle closes", () => {
  assert.deepEqual(shape([goal(act("none", null), act("done", null, true), act("soon", "2026-11-12"))]),
    [["today", []], ["2026-11-12", ["soon"]], ["none", ["none", "done"]], ["end", []]]);
});

test("every action is on exactly one row", () => {
  const days = Array.from({ length: 500 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const goals = [goal(...days.map((d) => act(d, d)), act("none", null))];
  for (const today of ["2026-01-01", TODAY, "2026-12-26", "2026-12-31"]) {
    const ids = buildTimeline(goals, today).flatMap((r) => r.actions.map((a) => a.id));
    assert.equal(ids.length, 501);
    assert.equal(new Set(ids).size, 501);
    const dated = ids.filter((id) => id !== "none");
    assert.deepEqual(dated, [...dated].sort());
  }
});

test("done actions can be hidden, with the rows they leave empty", () => {
  const goals = [goal(act("a", "2026-11-08", true), act("b", "2026-11-12"), act("c", null, true))];
  assert.deepEqual(shape(goals, TODAY, { hideDone: true }), [["today", []], ["2026-11-12", ["b"]], ["end", []]]);
});

test("the summary counts what is left and picks the next action", () => {
  const goals = [goal(act("none", null), act("later", "2026-12-01"), act("week", "2026-11-12"), act("late", "2026-11-01"), act("done", "2026-10-01", true))];
  const { next, ...counts } = timelineSummary(goals, TODAY);
  assert.deepEqual(counts, { late: 1, week: 1, later: 1, none: 1, done: 1 });
  assert.equal(next.id, "late");
  assert.equal(timelineSummary([goal(act("x", null, true))], TODAY).next, null);
});

test("the line under the counter says what to do next", () => {
  const line = (...actions) => nextLine(timelineSummary([goal(...actions)], TODAY), TODAY);
  assert.equal(line(act("a", "2026-11-01")), "1 action is late. Start with “Do a”.");
  assert.equal(line(act("a", "2026-11-01"), act("b", "2026-10-01")), "2 actions are late. Start with “Do b”.");
  assert.equal(line(act("a", TODAY)), "Next: “Do a”, due today.");
  assert.equal(line(act("a", "2026-11-15")), "Next: “Do a”, due in 5 days.");
  assert.equal(line(act("a", null)), "Next: “Do a”. It has no date.");
  assert.equal(line(act("a", null, true)), null);
});

test("days are named from today, with the year when it differs", () => {
  assert.deepEqual(["2026-11-09", "2026-11-11", "2026-11-08"].map((d) => relativeDay(d, TODAY)), ["yesterday", "tomorrow", "2 days ago"]);
  assert.equal(dayLabel("2027-01-05", TODAY), "Jan 5, 2027");
});

test("the bar is full only when everything is done", () => {
  const filled = (...args) => progressBlocks(...args).filter(Boolean).length;
  assert.deepEqual(progressBlocks(1, 3), [true, false, false]);
  assert.equal(progressBlocks(5, 100).length, 24);
  assert.equal(filled(1, 100), 1);
  assert.equal(filled(99, 100), 23);
  assert.equal(filled(100, 100), 24);
  assert.deepEqual(progressBlocks(0, 0), []);
});

test("a move leaves an outline on its old day, which is not an action", () => {
  const at = (due, today = TODAY, goals = []) => buildTimeline(goals, today, { ghost: { id: "m", title: "Do m", due } }).filter((r) => r.ghost);
  assert.deepEqual(["2026-11-12", null, TODAY, "2026-12-31"].map((d) => at(d).map((r) => r.key)), [["2026-11-12"], ["none"], ["today"], ["end"]]);
  const [earlier] = at("2026-09-02");
  assert.deepEqual([earlier.key, earlier.note, earlier.late, earlier.actions], ["earlier", "Sep 2", 0, []]);
  const [shared] = at("2026-11-08", TODAY, [goal(act("a", "2026-11-08", true))]);
  assert.deepEqual([shared.actions.map((a) => a.id), shared.done], [["a"], true]);
  const keys = buildTimeline([goal(act("a", "2026-11-11"), act("b", "2026-11-13"))], TODAY, { ghost: { id: "m", title: "Do m", due: "2026-11-12" } }).map((r) => r.key);
  assert.deepEqual(keys, ["today", "2026-11-11", "2026-11-12", "2026-11-13", "end"]);
});
