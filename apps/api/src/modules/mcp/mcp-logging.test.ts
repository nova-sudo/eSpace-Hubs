/**
 * Logging every tracker type over MCP (plans, checklists, date logs,
 * incidents), goal import with archive, delete and remove, and the
 * workflow prompts. Pure helpers first, then the tools through a real MCP
 * client with the data and write layers stubbed in memory.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { GoalL1, User } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { GoalTreeView, McpData, RawEntry } from "./data.js";
import {
  applyChecklistEdit,
  checklistState,
  fillTimestamp,
  mergePeriodFill,
  periodForm,
  pickWindow,
  planGrid,
} from "./entries.js";
import { checkReading, loggingGuide } from "./logging.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";
import { buildImportTree, removeGoal } from "./tree-edit.js";
import type { McpWrites, ReadingInput } from "./writes.js";

const PLAN = {
  widget: "COMPOSED",
  composed: {
    cadence: "monthly",
    cycleStart: "2027-01-01",
    cycleEnd: "2027-03-31",
    periods: [
      { key: "m1", label: "January kickoff", fields: [{ id: "talk", kind: "checkbox", label: "Gave talk" }] },
      { key: "m2", label: "February", prompt: "Pair on a design" },
      { key: "m3", label: "March" },
    ],
  },
  fields: [
    { id: "hours", kind: "number", label: "Hours" },
    { id: "lvl", kind: "select", label: "Level", options: ["Low", "High"] },
    { id: "doc", kind: "link", label: "Doc", optional: true },
  ],
};

const FEB_15 = Date.parse("2027-02-15T10:00:00Z");
const entry = (ts: string, value: unknown): RawEntry => ({ id: ts, ts: Date.parse(ts), value, note: null, source: "manual" });
const status = (err: unknown) => (err instanceof HttpError ? err.status : null);

// ─── plans ───────────────────────────────────────────────────────────

test("planGrid lays out the plan's windows like the website's stepper", () => {
  const grid = planGrid(PLAN, [entry("2027-01-10T00:00:00Z", { periodKey: "2027-01", values: { talk: true } })], FEB_15);
  assert.equal(grid.periodic, true);
  assert.deepEqual(grid.windows.map((w) => [w.number, w.key, w.state]), [[1, "2027-01", "filled"], [2, "2027-02", "current"], [3, "2027-03", "future"]]);
  assert.equal(grid.windows[0]!.end, "2027-01-31");
  assert.equal(grid.currentIndex, 1);
  assert.throws(() => planGrid({ widget: "COUNTER" }, [], FEB_15), /isn't a plan/);
});

test("planGrid doesn't fill a period from a replaced plan's entry", () => {
  const old = entry("2027-01-10T00:00:00Z", { periodKey: "2027-Q1", values: { talk: true } });
  assert.deepEqual(planGrid(PLAN, [old], FEB_15).windows.map((w) => w.state), ["owed", "current", "future"]);
});

test("pickWindow finds a period by current, number, key or label", () => {
  const grid = planGrid(PLAN, [], FEB_15);
  assert.equal(pickWindow(grid, undefined), 1);
  assert.equal(pickWindow(grid, 1), 0);
  assert.equal(pickWindow(grid, "2027-03"), 2);
  assert.equal(pickWindow(grid, "jan"), 0);
  assert.throws(() => pickWindow(grid, 9), /No period "9"/);
  const late = planGrid(PLAN, [], Date.parse("2027-08-01T00:00:00Z"));
  assert.throws(() => pickWindow(late, "current"), /outside this plan's cycle/);
});

test("periodForm resolves the period's own fields and what's saved", () => {
  const entries = [
    entry("2027-02-03T00:00:00Z", { periodKey: "2027-02", values: { hours: 4 }, evidence: { hours: "PR !12" } }),
    entry("2027-01-10T00:00:00Z", { periodKey: "2027-01", values: { talk: true } }),
  ];
  const grid = planGrid(PLAN, entries, FEB_15);
  const jan = periodForm(PLAN, grid, 0, entries);
  assert.deepEqual(jan.fields.map((f) => f.id), ["talk"]);
  assert.equal(jan.title, "January kickoff");
  assert.deepEqual(jan.values, { talk: true });
  const feb = periodForm(PLAN, grid, 1, entries);
  assert.equal(feb.prompt, "Pair on a design");
  assert.deepEqual(feb.fields.map((f) => f.id), ["hours", "lvl", "doc"]);
  assert.deepEqual(feb.evidence, { hours: "PR !12" });
  assert.equal(periodForm(PLAN, grid, 2, entries).saved, false);
});

test("mergePeriodFill merges over the saved record and checks each field", () => {
  const entries = [entry("2027-02-03T00:00:00Z", { periodKey: "2027-02", values: { hours: 4 }, evidence: { hours: "PR !12" } })];
  const grid = planGrid(PLAN, entries, FEB_15);
  const form = periodForm(PLAN, grid, 1, entries);
  const out = mergePeriodFill(form, { Level: "high", doc: "https://x.test/a" }, { lvl: "Design review notes" });
  assert.deepEqual(out.value, {
    values: { hours: 4, lvl: "High", doc: "https://x.test/a" },
    evidence: { hours: "PR !12", lvl: "Design review notes" },
    periodKey: "2027-02",
  });
  assert.deepEqual(out.changed.sort(), ["doc", "lvl"]);
  assert.deepEqual(mergePeriodFill(form, { hours: null }, { hours: null }).value.values, {});
  assert.throws(() => mergePeriodFill(form, { hours: "four" }, {}), /takes a number/);
  assert.throws(() => mergePeriodFill(form, { lvl: "Mid" }, {}), /one of: Low, High/);
  assert.throws(() => mergePeriodFill(form, { doc: "not a link" }, {}), /http/);
  assert.throws(() => mergePeriodFill(form, { nope: 1 }, {}), /No field "nope"/);
  assert.throws(() => mergePeriodFill(form, {}, {}), /Nothing to save/);
});

test("mergePeriodFill refuses automatic fields and carries their provenance", () => {
  const spec = { ...PLAN, fields: [{ id: "prs", kind: "number", label: "PRs", source: { template: "x" } }, PLAN.fields[0]] };
  const entries = [entry("2027-02-03T00:00:00Z", { periodKey: "2027-02", values: { prs: 3 }, auto: { prs: { value: 3 } } })];
  const grid = planGrid(spec, entries, FEB_15);
  const form = periodForm(spec, grid, 1, entries);
  assert.throws(() => mergePeriodFill(form, { prs: 5 }, {}), /automatically/);
  assert.deepEqual(mergePeriodFill(form, { hours: 2 }, {}).value.auto, { prs: { value: 3 } });
});

test("fillTimestamp: now in the current period, the midpoint for a past one, never the future", () => {
  const grid = planGrid(PLAN, [], FEB_15);
  assert.equal(fillTimestamp(grid.windows[1]!, FEB_15).getTime(), FEB_15);
  const jan = fillTimestamp(grid.windows[0]!, FEB_15);
  assert.ok(jan.getTime() > Date.parse("2027-01-10") && jan.getTime() < Date.parse("2027-01-20"));
  assert.throws(() => fillTimestamp(grid.windows[2]!, FEB_15), /hasn't started/);
  assert.equal(fillTimestamp(null, FEB_15).getTime(), FEB_15);
});

// ─── checklists ──────────────────────────────────────────────────────

test("checklistState: saved list, else list answers, else the seed", () => {
  const spec = {
    widget: "MILESTONE",
    manual: { items: ["Seed one", { label: "Seed two" }] },
    context: { questions: [{ id: "steps", kind: "list" }] },
  };
  assert.deepEqual(checklistState(spec, [], {}, FEB_15).items.map((i) => i.label), ["Seed one", "Seed two"]);
  const ctx = checklistState(spec, [], { steps: ["Write RFC", "Ship it", "Write RFC"] }, FEB_15);
  assert.equal(ctx.from, "context");
  assert.deepEqual(ctx.items.map((i) => i.id), ["ctx-0", "ctx-1"]);
  const saved = checklistState(spec, [entry("2027-02-01T00:00:00Z", { items: [{ id: "m-1", label: "Mine", done: true }] })], {}, FEB_15);
  assert.equal(saved.from, "saved");
  assert.equal(saved.periodKey, null);
  const emptied = checklistState(spec, [entry("2027-02-01T00:00:00Z", { items: [] })], {}, FEB_15);
  assert.equal(emptied.from, "seed", "an emptied one-time list re-seeds");
});

test("checklistState: a recurring checklist reads the current period only", () => {
  const spec = { widget: "RECURRING_MILESTONE", manual: { cadence: "quarterly", items: ["Drill"] } };
  const old = entry("2026-11-01T00:00:00Z", { periodKey: "2026-Q4", items: [{ id: "a", label: "Drill", done: true }] });
  const st = checklistState(spec, [old], {}, FEB_15);
  assert.equal(st.periodKey, "2027-Q1");
  assert.equal(st.from, "seed");
  assert.equal(st.items[0]!.done, false);
});

test("applyChecklistEdit ticks, adds, removes and annotates by id or label", () => {
  const items = [
    { id: "a", label: "Write RFC", done: false },
    { id: "b", label: "Ship it", done: false },
  ];
  const out = applyChecklistEdit(items, { check: ["write rfc"], add: ["Demo"], remove: ["b"], evidence: { a: "doc link" } }, (i) => `m-${i}`);
  assert.deepEqual(out.items, [
    { id: "a", label: "Write RFC", done: true, evidence: "doc link" },
    { id: "m-0", label: "Demo", done: false },
  ]);
  assert.equal(items[0]!.done, false, "input is not mutated");
  assert.throws(() => applyChecklistEdit(items, { check: ["nope"] }, () => "x"), /No checklist item "nope"/);
  assert.throws(() => applyChecklistEdit(items, {}, () => "x"), /Nothing to change/);
});

// ─── record_reading shapes ───────────────────────────────────────────

test("loggingGuide names the tool for every tracker type", () => {
  assert.equal(loggingGuide({ widget: "COUNTER" }).logWith, "record_reading");
  assert.equal(loggingGuide({ widget: "DATE_LOG" }).logWith, "record_reading");
  assert.equal(loggingGuide({ widget: "INCIDENT_LOG" }).logWith, "record_reading");
  assert.equal(loggingGuide({ widget: "MILESTONE" }).logWith, "update_checklist");
  assert.equal(loggingGuide({ widget: "COMPOSED" }).logWith, "get_period, then fill_period");
  assert.equal(loggingGuide({ widget: "MERGED_COUNT" }).logWith, null);
  assert.equal(loggingGuide(null).logWith, null);
});

test("checkReading takes a day for a date log and an incident object", () => {
  assert.equal(checkReading(loggingGuide({ widget: "DATE_LOG" }), "2027-02-03"), "2027-02-03T00:00:00.000Z");
  assert.throws(() => checkReading(loggingGuide({ widget: "DATE_LOG" }), "Feb 3"), /YYYY-MM-DD/);
  const inc = loggingGuide({ widget: "INCIDENT_LOG" });
  assert.deepEqual(checkReading(inc, { severity: "p2", downtime: 30, rca: " db lock ", preventive: "open", extra: 1 }), {
    severity: "P2",
    downtime: 30,
    rca: "db lock",
    preventive: "open",
  });
  assert.deepEqual(checkReading(inc, { deliverables: 12 }), { deliverables: 12 });
  assert.throws(() => checkReading(inc, { severity: "P9" }), /P1, P2, P3 or P4/);
  assert.throws(() => checkReading(inc, { severity: "P1", downtime: -1 }), /downtime/);
  assert.throws(() => checkReading(inc, 5), /incident object/);
});

// ─── tree import and delete ──────────────────────────────────────────

test("buildImportTree makes a fresh tree; removeGoal drops a goal or an objective", () => {
  let n = 0;
  const l1s = buildImportTree(
    [{ title: "Growth", category: "eng", weightage: 60, goals: [{ title: "PDP", dueDate: "2027-06-30" }, { title: "Talks" }] }, { title: "Delivery" }],
    () => `id${++n}`,
  );
  assert.deepEqual(l1s.map((o) => [o.id, o.title, o.l2s.map((g) => [g.id, g.title, g.category])]), [
    ["id1", "Growth", [["id2", "PDP", "eng"], ["id3", "Talks", "eng"]]],
    ["id4", "Delivery", []],
  ]);
  assert.equal(l1s[0]!.l2s[0]!.dueDate, "2027-06-30");
  const g = removeGoal(l1s, "id3");
  assert.equal(g.level, "goal");
  assert.equal(g.l1s[0]!.l2s.length, 1);
  const o = removeGoal(l1s, "id1");
  assert.deepEqual(o.removed, { title: "Growth", goals: 2 });
  assert.equal(o.l1s.length, 1);
  assert.throws(() => removeGoal(l1s, "nope"), (e) => status(e) === 404);
  assert.throws(() => removeGoal(l1s, "asg_x"), (e) => status(e) === 403);
});

// ─── tools through a real client ────────────────────────────────────

function setup(now = FEB_15) {
  let tree: GoalL1[] = [
    {
      id: "o1", code: "", title: "Growth", description: "", rubric: "", weightage: 100, category: "eng",
      l2s: ["plan", "list", "inc", "pending"].map((id) => ({
        id, code: "", title: id.toUpperCase(), description: "", rubric: "", weightage: 25, priority: "" as const, startDate: "", dueDate: "", category: "eng",
      })),
    },
  ];
  const specs: Record<string, Record<string, unknown>> = {
    plan: PLAN,
    list: { widget: "MILESTONE", manual: { items: ["Write RFC", "Ship it"] } },
    inc: { widget: "INCIDENT_LOG" },
    pending: { ...PLAN, approval: { status: "pending" } },
  };
  const inputs: Record<string, RawEntry[]> = {
    plan: [entry("2027-02-03T00:00:00Z", { periodKey: "2027-02", values: { hours: 4 } })],
  };
  const appended: ReadingInput[] = [];
  const calls: Array<[string, unknown]> = [];
  const view = (): GoalTreeView => ({ l1s: tree, assigned: [], updatedAt: null });
  const data = {
    goalTree: async () => view(),
    goalSpec: async (_p: McpPrincipal, id: string) => specs[id] ?? null,
    goalInputs: async (_p: McpPrincipal, id: string) => inputs[id] ?? [],
    goalContextAnswers: async () => ({}),
    countUnreadNotifications: async () => 0,
  } as unknown as McpData;
  const noop = async () => { throw new Error("unused"); };
  const writes: McpWrites = {
    async editTree(_p, edit) {
      const out = edit(tree);
      tree = out.l1s;
      calls.push(["editTree", out.audit]);
      return out.result;
    },
    async appendReading(_p, input) {
      appended.push(input);
      return { id: `r${appended.length}` };
    },
    upsertEvidence: noop,
    putContext: noop,
    saveTracker: noop,
    async replaceTree(_p, l1s, archiveLabel) {
      calls.push(["replaceTree", archiveLabel]);
      tree = l1s;
      return { archived: Boolean(archiveLabel), replacedObjectives: 1 };
    },
    async removeTracker(_p, goalId) {
      calls.push(["removeTracker", goalId]);
      const had = Boolean(specs[goalId]);
      delete specs[goalId];
      return { deleted: had };
    },
  };
  const principal: McpPrincipal = {
    userId: new ObjectId(),
    orgId: new ObjectId(),
    user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
    tokenId: new ObjectId(),
    scopes: ["goals:read", "goals:write"],
  };
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, {
    now: () => new Date(now),
    audit: async () => {},
    writes,
  });
  return { server, appended, calls, tree: () => tree };
}

async function connect(now?: number) {
  const s = setup(now);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([s.server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: Boolean(r.isError), body: r.isError ? r.content[0]!.text : JSON.parse(r.content[0]!.text) };
  };
  return { ...s, client, call, close: () => Promise.all([client.close(), s.server.close()]) };
}

test("get_period shows the plan, the owed periods and the current form", async () => {
  const c = await connect();
  const out = await c.call("get_period", { goal_id: "plan" });
  assert.equal(out.isError, false);
  assert.deepEqual(out.body.periods.map((p: { state: string }) => p.state), ["owed", "filled", "future"]);
  assert.deepEqual(out.body.owed, [1]);
  assert.equal(out.body.period.key, "2027-02");
  assert.equal(out.body.period.asks, "Pair on a design");
  assert.equal(out.body.fields.find((f: { id: string }) => f.id === "hours").value, 4);
  const jan = await c.call("get_period", { goal_id: "plan", period: 1 });
  assert.equal(jan.body.period.title, "January kickoff");
  assert.match((await c.call("get_period", { goal_id: "list" })).body, /isn't a plan/);
  await c.close();
});

test("fill_period merges, back-fills a past period and refuses unapproved plans", async () => {
  const c = await connect();
  const now = await c.call("fill_period", { goal_id: "plan", values: { lvl: "Low" }, evidence: { lvl: "1:1 notes" } });
  assert.equal(now.isError, false);
  assert.deepEqual(c.appended[0]!.value, { values: { hours: 4, lvl: "Low" }, evidence: { lvl: "1:1 notes" }, periodKey: "2027-02" });
  assert.equal(c.appended[0]!.ts.getTime(), FEB_15);
  assert.deepEqual(now.body.stillEmpty, []);

  const jan = await c.call("fill_period", { goal_id: "plan", period: "Jan", values: { talk: true } });
  assert.equal(jan.body.period.key, "2027-01");
  assert.ok(c.appended[1]!.ts.getTime() < Date.parse("2027-02-01"));

  assert.match((await c.call("fill_period", { goal_id: "plan", period: 3, values: { hours: 1 } })).body, /hasn't started/);
  assert.match((await c.call("fill_period", { goal_id: "pending", values: { hours: 1 } })).body, /waiting for approval/);
  assert.match((await c.call("fill_period", { goal_id: "nope", values: { hours: 1 } })).body, /No goal/);
  assert.equal(c.appended.length, 2);
  await c.close();
});

test("update_checklist writes the whole list like the widget", async () => {
  const c = await connect();
  const out = await c.call("update_checklist", { goal_id: "list", check: ["Write RFC"], add: ["Demo"] });
  assert.equal(out.isError, false);
  assert.equal(out.body.done, 1);
  assert.equal(out.body.total, 3);
  const items = (c.appended[0]!.value as { items: Array<{ label: string; done: boolean }> }).items;
  assert.deepEqual(items.map((i) => [i.label, i.done]), [["Write RFC", true], ["Ship it", false], ["Demo", false]]);
  assert.match((await c.call("update_checklist", { goal_id: "plan", check: ["x"] })).body, /isn't a checklist/);
  await c.close();
});

test("record_reading logs an incident", async () => {
  const c = await connect();
  const out = await c.call("record_reading", { goal_id: "inc", value: { severity: "P1", downtime: 12 } });
  assert.equal(out.isError, false);
  assert.deepEqual(c.appended[0]!.value, { severity: "P1", downtime: 12 });
  await c.close();
});

test("import_goals needs an archive label before replacing goals", async () => {
  const c = await connect();
  const objectives = [{ title: "Craft", goals: [{ title: "Write docs", due_date: "2027-06-30" }] }];
  assert.match((await c.call("import_goals", { objectives })).body, /archive_label/);
  assert.equal(c.calls.length, 0);
  const out = await c.call("import_goals", { objectives, archive_label: "2026 cycle" });
  assert.equal(out.isError, false);
  assert.equal(out.body.archived, "2026 cycle");
  assert.deepEqual(c.calls[0], ["replaceTree", "2026 cycle"]);
  assert.equal(c.tree()[0]!.title, "Craft");
  assert.equal(c.tree()[0]!.l2s[0]!.dueDate, "2027-06-30");
  await c.close();
});

test("delete_goal and remove_tracker", async () => {
  const c = await connect();
  const del = await c.call("delete_goal", { goal_id: "inc" });
  assert.equal(del.body.deleted, "goal");
  assert.equal(c.tree()[0]!.l2s.some((g) => g.id === "inc"), false);
  const rm = await c.call("remove_tracker", { goal_id: "list" });
  assert.equal(rm.body.removed, true);
  assert.match((await c.call("remove_tracker", { goal_id: "list" })).body, /no tracker/);
  assert.match((await c.call("remove_tracker", { goal_id: "asg_1" })).body, /Shared goals/);
  await c.close();
});

test("the workflow prompts come with a write token", async () => {
  const c = await connect();
  const names = (await c.client.listPrompts()).prompts.map((p) => p.name);
  for (const n of ["onboard_me", "check_and_fill", "catch_up", "evidence_sweep", "start_new_cycle"]) assert.ok(names.includes(n), n);
  const sweep = await c.client.getPrompt({ name: "evidence_sweep", arguments: { work: "PR !12 Add cache" } });
  assert.match((sweep.messages[0]!.content as { text: string }).text, /PR !12 Add cache/);
  await c.close();
});
