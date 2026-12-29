import assert from "node:assert/strict";
import test from "node:test";
import { whatIf } from "./what-if.js";
import { goalOpening, teamOpening } from "./opening.js";

const NOW = Date.parse("2026-10-15T00:00:00Z");
const entry = (d: string, value: unknown) => ({ id: d, ts: Date.parse(`${d}T12:00:00Z`), value, note: null, source: "manual" as const });
const ask = (spec: Record<string, unknown> | null, entries: ReturnType<typeof entry>[], over: object = {}) =>
  whatIf({ goalId: "g", title: "Share", spec, entries, saved: null, dueDate: "2026-12-31", now: NOW, ...over });
const counter = { widget: "COUNTER", manual: { unit: "sessions", target: { op: ">=", value: 6 } }, tierScale: { achieved: 6, overAchieved: 9, roleModel: 12 } };

test("a total is projected with the pace each level takes", () => {
  const r = ask(counter, [entry("2026-03-01", 2), entry("2026-06-01", 2)]);
  assert.ok(typeof r !== "string", String(r));
  assert.deepEqual([r.block.have, r.block.every, r.block.levels.map((l) => l.name)], [4, "week", ["Achieved", "Over achieved", "Role model"]]);
  assert.deepEqual(r.block.history.map((h) => h.value), [2, 4]);
  assert.match(r.words, /Achieved \(6 sessions\) takes 0\.2 a week/);
  assert.ok(r.block.levels.every((l) => l.per! <= r.block.most), "every level is within the slider");
});

test("nothing logged yet starts at zero, a budget counts down, a rating says why not", () => {
  const zero = ask(counter, []);
  assert.ok(typeof zero !== "string" && zero.block.have === 0 && zero.block.pace === 0);
  const budget = ask({ widget: "INCIDENT_LOG", manual: { target: { op: "<=", value: 120, unit: "minutes" } } }, [entry("2026-05-01", { severity: "P1", downtime: 100 })]);
  assert.ok(typeof budget !== "string" && budget.block.limit && budget.block.have === 100, String(budget));
  assert.match(ask({ widget: "SCALE", manual: { target: { op: ">=", value: 4 } } }, [entry("2026-05-01", 4)]) as string, /is a rating/);
  assert.match(ask(null, []) as string, /no tracker/);
  assert.match(ask(counter, [], { now: Date.parse("2026-12-31T12:00:00Z") }) as string, /time is over/);
});

const row = (id: string, over: object) => ({ id, title: id, variant: "manual", source: null, periods: null, ...over });
const facts = (goals: object[], over: object = {}) =>
  ({ now: new Date(NOW), tree: { l1s: [], assigned: [] }, standings: new Map(), snapshots: [], health: { groups: [{ goals }] }, ...over }) as never;

test("home opens only when something changed in the last week", () => {
  const old = row("journal", { periods: [{ key: "a", label: "W30", start: "2026-07-19", end: "2026-07-25", state: "owed" }] });
  assert.equal(goalOpening(facts([old]), null), null);
  const fresh = row("journal", { periods: [{ key: "b", label: "W41", start: "2026-10-04", end: "2026-10-10", state: "owed" }] });
  const v = goalOpening(facts([fresh]), { status: "active", goals: [{ goalId: "journal", actions: [{ id: "x", title: "Drill", due: "2026-10-12", doneAt: null }, { id: "y", title: "Old", due: "2026-08-01", doneAt: null }] }] } as never)!;
  assert.equal(v.title, "1 check-in missed and 1 plan action ran late this week");
  assert.deepEqual((v.blocks[0] as { items: Array<{ title: string }> }).items.map((i) => i.title), ["journal", "Drill"]);
});

test("a measured goal slipped when it met its target the week before", () => {
  const ci = row("ci", { source: { widget: "BUILD_PASS_RATE" } });
  const weeks = (a: number, b: number) => [["W41-2026", a], ["W42-2026", b]].map(([week, v]) => ({ week, goalReadings: { ci: { cumulative: v } } }));
  const standings = new Map([["ci", { span: null, op: ">=", need: 90, unit: "%" }]]);
  assert.equal(goalOpening(facts([ci], { standings, snapshots: weeks(93, 84) }), null)!.title, "1 goal slipped this week");
  assert.equal(goalOpening(facts([ci], { standings, snapshots: weeks(80, 84) }), null), null, "it was below before");
});

test("a manager hears who is waiting, or nothing", () => {
  assert.equal(teamOpening([], []), null);
  const h = { user: { id: "u", displayName: "Sara" }, summary: { byStatus: {}, openDisputes: 1, packet: null }, groups: [] };
  assert.equal(teamOpening([h as never], [])!.title, "1 person is waiting on you");
});
