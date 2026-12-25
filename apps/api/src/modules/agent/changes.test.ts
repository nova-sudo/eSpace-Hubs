import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpData, RawEntry } from "../mcp/data.js";
import type { McpPrincipal } from "../mcp/tokens.js";
import { ACTIONS, changeOf, undoOf } from "./changes.js";
import { describeCall } from "./tools.js";

const NOW = new Date("2026-12-25T10:00:00Z");
const me = {} as McpPrincipal;
const at = (id: string, d: string, value: unknown): RawEntry => ({ id, ts: Date.parse(`${d}T12:00:00Z`), value, note: null, source: "mcp" });

const list = (...done: boolean[]) => ({ items: done.map((d, i) => ({ id: `i${i}`, label: `Step ${i}`, done: d })) });
const GOALS: Record<string, { spec: Record<string, unknown>; entries: RawEntry[] }> = {
  quarter: { spec: { widget: "COUNTER", manual: { unit: "sessions", cadence: "quarterly", target: { op: ">=", value: 6 } } }, entries: [at("e2", "2026-12-03", 1), at("e1", "2026-11-05", 3), at("e0", "2026-08-05", 2)] },
  rate: { spec: { widget: "SCALE", manual: { target: { op: ">=", value: 4 } } }, entries: [at("r1", "2026-12-01", 3)] },
  steps: { spec: { widget: "MILESTONE" }, entries: [at("m2", "2026-12-02", list(true, true, false)), at("m1", "2026-12-01", list(true, false, false))] },
  asg_1: { spec: { widget: "COUNTER" }, entries: [at("s1", "2026-12-01", 1)] },
};
const l2s = Object.keys(GOALS).map((id) => ({ id, title: `Goal ${id}`, description: "", weightage: 20, dueDate: "2026-12-31" }));
const data = {
  goalTree: async () => ({ l1s: [{ id: "o1", title: "Grow", l2s }], assigned: [], updatedAt: null }),
  goalSpec: async (_p: unknown, id: string) => GOALS[id]?.spec ?? null,
  goalInputs: async (_p: unknown, id: string) => GOALS[id]?.entries ?? [],
  goalContextAnswers: async () => ({}),
} as unknown as McpData;
const change = (name: string, args: Record<string, unknown>) => changeOf(data, me, name, args, NOW);

test("a reading says what the number was and will be, in its period", async () => {
  assert.deepEqual(await change("record_reading", { goal_id: "quarter", value: 1 }), { title: "Add 1 session", effect: "4 to 5 sessions this quarter, target 6" });
  assert.match((await change("record_reading", { goal_id: "quarter", value: 2 }))!.effect!, /^4 to 6 sessions this quarter, target 6\. Target met$/);
  assert.equal((await change("record_reading", { goal_id: "quarter", value: 1, date: "2026-08-10" }))!.effect, "2 to 3 sessions in that period, target 6");
  assert.equal((await change("record_reading", { goal_id: "rate", value: 5, date: "2026-11-30" }))!.effect, "Your latest stays 3 of 5, target 4");
  assert.deepEqual(await change("record_reading", { goal_id: "rate", value: 4 }), { title: "Rate it 4 of 5", effect: "3 to 4 of 5, target 4. Target met" });
});

test("deleting an entry says what is left", async () => {
  assert.equal((await change("delete_entry", { goal_id: "quarter", entry_id: "e2" }))!.effect, "4 to 3 sessions this quarter, target 6");
  assert.equal((await change("delete_entry", { goal_id: "steps", entry_id: "m2" }))!.effect, "The save before it counts again");
  assert.deepEqual(await change("delete_entry", { goal_id: "quarter", entry_id: "nope" }), { title: ACTIONS.delete_entry });
});

test("a changed field shows its old value next to the new one", async () => {
  const args = { goal_id: "rate", due_date: "2027-01-15", weightage: 30, title: "Better reviews", description: "Now with words" };
  const { title, facts } = describeCall({ title: "Update goal", destructive: false }, args, { goal: new Map([["rate", "Goal rate"]]) }, await change("update_goal", args));
  assert.equal(title, "Change a goal");
  assert.deepEqual(Object.fromEntries(facts.map((f) => [f.label, f.value])), {
    Goal: "Goal rate", "Due date": "31 Dec 2026 to 15 Jan 2027", Weightage: "20 to 30", Title: "Goal rate to Better reviews", Description: "empty to Now with words",
  });
});

test("a checklist counts before and after, and deleting an objective counts its goals", async () => {
  assert.equal((await change("update_checklist", { goal_id: "steps", check: ["Step 2"] }))!.effect, "2 of 3 done to 3 of 3 done");
  assert.equal((await change("delete_goal", { goal_id: "o1" }))!.effect, "Its 4 goals go with it");
});

test("undo names the entry, and a shared goal has none", async () => {
  assert.deepEqual(await undoOf(data, me, "quarter", "e2"), { goalId: "quarter", entryId: "e2", what: "3 Dec 2026: 1", goal: "Goal quarter" });
  assert.equal(await undoOf(data, me, "asg_1", "s1"), null);
  assert.equal(await undoOf(data, me, "quarter", "gone"), null);
});

test("a title is never a tool's name", () => {
  for (const title of Object.values(ACTIONS)) assert.doesNotMatch(title, /_|reading/i);
});
