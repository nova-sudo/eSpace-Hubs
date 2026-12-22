/**
 * The manager action tools through a real client, with the manager layer
 * stubbed: who gets them, how choices map to the website's services, and
 * what is refused before anything is saved.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpScope, User } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { McpData, RawEntry } from "./data.js";
import { asManagementEntry, managementPlan, periodForm, pickWindow, planGrid } from "./entries.js";
import type { McpManagerActions } from "./manager-actions.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";

const NOW = new Date("2027-02-15T10:00:00Z");
const ALL: McpScope[] = ["goals:read", "goals:write", "team:read", "team:write"];
const READ_TOOLS = ["list_approvals", "list_grading_queue"];
const WRITE_TOOLS = ["decide_approval", "set_goal_grade", "answer_grade_dispute", "list_assignable_people", "open_assign_goal", "preview_shared_goal", "assign_goal"];

const LEVELS = { notAchieved: "none", achieved: "one", overAchieved: "two", roleModel: "three" };

async function connect(options: { scopes?: McpScope[]; role?: string } = {}) {
  const calls: Array<[string, unknown]> = [];
  const role = options.role ?? "manager";
  const principal: McpPrincipal = {
    userId: new ObjectId(),
    orgId: new ObjectId(),
    user: { status: "active", role, roles: [role] } as unknown as User,
    tokenId: new ObjectId(),
    scopes: options.scopes ?? ALL,
  };
  let grade = {
    goalId: "g1", tier: "achieved" as const, note: "Solid", gradedByName: "Me", gradedAt: NOW.toISOString(),
    periodKey: "2026", eventId: "e1", ack: { at: NOW.toISOString(), disagree: true, note: "I shipped more" },
  };
  const user = { id: "u1", displayName: "Sam", role: "dev" as const, department: null };
  const goal = { id: "g1", title: "Talks", category: "eng" };
  const manager = {
    approvals: async () => [
      {
        user, goal, submittedAt: NOW.getTime() - 3 * 86_400_000, cadence: "weekly", fields: [], autoFields: [], periods: [],
        tiers: LEVELS, cadenceTiers: null, tiersSource: "ai" as const,
      },
    ],
    toGrade: async () => [
      { user, goal, kindLabel: "Composed", tiers: LEVELS, note: "Needs judgement", since: "2027-02-10T10:00:00Z", verdict: null },
      { user, goal: { ...goal, id: "g2" }, kindLabel: null, tiers: null, note: "", since: null, verdict: { tier: "achieved" } },
    ],
    disputes: async () => [
      { user, goal, gradeId: "e1", tier: "achieved" as const, note: "Solid", gradedByName: "Me", gradedAt: "x", periodKey: "2026", dispute: { note: "I shipped more", at: "y" } },
    ],
    async decide(_p: unknown, userId: string, goalId: string, input: { decision: unknown }) {
      if (userId !== "u1") throw new HttpError(404, "not_found", "That teammate isn't on your team.");
      calls.push(["decide", { goalId, ...input }]);
      return { status: input.decision === "approve" ? "approved" : "rejected", goalTitle: "Talks", laddersChanged: false, report: "Sam" };
    },
    currentGrade: async () => grade,
    async grade(_p: unknown, userId: string, goalId: string, input: { tier: string; note: string; periodKey?: string }) {
      calls.push(["grade", { userId, goalId, ...input }]);
      return {
        unchanged: false, goalTitle: "Talks", report: "Sam",
        verdict: { goalId, tier: input.tier, note: input.note, gradedByName: "Me", source: "manager", periodKey: input.periodKey ?? "2027", changedFrom: null, eventId: "e2" },
      };
    },
    people: async () => [
      { id: "u1", displayName: "Sam", email: "s@x", roles: ["dev"], canFill: true, managerId: principal.userId.toHexString() },
      { id: "u2", displayName: "Kim", email: "k@x", roles: ["dev"], canFill: true, managerId: null },
    ],
    async assign(_p: unknown, input: Record<string, unknown>) {
      calls.push(["assign", input]);
      return { id: "a1", goalId: "asg_a1", title: input.title, assignees: [{ displayName: "Sam" }], viewers: [] };
    },
  } as unknown as McpManagerActions;
  const server = createMcpServer(principal, {} as McpData, { clientName: null, ip: null, ua: null }, {
    now: () => NOW, audit: async () => {}, manager,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(b), client.connect(a)]);
  return {
    calls,
    setGrade: (next: Partial<typeof grade>) => { grade = { ...grade, ...next }; },
    names: async () => (await client.listTools()).tools.map((t) => t.name),
    call: async (name: string, args: Record<string, unknown> = {}) => {
      const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
      return { isError: Boolean(r.isError), body: r.isError ? r.content[0]!.text : JSON.parse(r.content[0]!.text) };
    },
    close: () => Promise.all([client.close(), server.close()]),
  };
}

test("tools follow team access: none for a dev or without the scope, reads only for team:read", async () => {
  for (const [options, reads, writes] of [
    [{ role: "dev" }, false, false],
    [{ scopes: ["goals:read", "goals:write"] as McpScope[] }, false, false],
    [{ scopes: ["goals:read", "team:read"] as McpScope[] }, true, false],
    [{}, true, true],
  ] as const) {
    const c = await connect(options as Parameters<typeof connect>[0]);
    const names = await c.names();
    for (const n of READ_TOOLS) assert.equal(names.includes(n), reads, `${n} ${JSON.stringify(options)}`);
    for (const n of WRITE_TOOLS) assert.equal(names.includes(n), writes, `${n} ${JSON.stringify(options)}`);
    await c.close();
  }
});

test("the queues list what is waiting, with ids and tier names a card can use", async () => {
  const c = await connect();
  const approvals = (await c.call("list_approvals")).body;
  assert.equal(approvals.approvals[0].waitingDays, 3);
  assert.deepEqual(approvals.approvals[0].levels, { not_achieved: "none", achieved: "one", over_achieved: "two", role_model: "three" });
  const queue = (await c.call("list_grading_queue")).body;
  assert.deepEqual(queue.toGrade.map((x: { goal: { id: string } }) => x.goal.id), ["g1"]);
  assert.equal(queue.alreadyGraded, 1);
  assert.equal(queue.toGrade[0].levels.over_achieved, "two");
  assert.equal(queue.disputes[0].theirReason, "I shipped more");
  await c.close();
});

test("decide_approval maps to the website's decision and keeps the levels not edited", async () => {
  const c = await connect();
  await c.call("decide_approval", { user_id: "u1", goal_id: "g1", decision: "send_back", note: " Add targets " });
  assert.deepEqual(c.calls[0], ["decide", { goalId: "g1", decision: "request_changes", note: "Add targets" }]);
  await c.call("decide_approval", { user_id: "u1", goal_id: "g1", decision: "approve", levels: { achieved: "1 talk" } });
  const sent = c.calls[1]![1] as { decision: string; tiers: unknown; cadenceTiers: unknown };
  assert.equal(sent.decision, "approve");
  assert.deepEqual(sent.tiers, { ...LEVELS, achieved: "1 talk" });
  assert.equal(sent.cadenceTiers, undefined);
  assert.match((await c.call("decide_approval", { user_id: "zz", goal_id: "g1", decision: "approve" })).body, /isn't on your team/);
  await c.close();
});

test("set_goal_grade saves the tier the manager chose and refuses any other", async () => {
  const c = await connect();
  const out = await c.call("set_goal_grade", { user_id: "u1", goal_id: "g1", tier: "over_achieved" });
  assert.equal(out.body.tier, "over_achieved");
  assert.deepEqual(c.calls, [["grade", { userId: "u1", goalId: "g1", tier: "over_achieved", note: "" }]]);
  assert.equal((await c.call("set_goal_grade", { user_id: "u1", goal_id: "g1", tier: "great" })).isError, true);
  assert.equal(c.calls.length, 1);
  await c.close();
});

test("answer_grade_dispute: keep needs a new reason, change needs another tier, same period", async () => {
  const c = await connect();
  const base = { user_id: "u1", goal_id: "g1", grade_id: "e1" };
  assert.match((await c.call("answer_grade_dispute", { ...base, answer: "keep" })).body, /Say why/);
  assert.match((await c.call("answer_grade_dispute", { ...base, answer: "keep", note: "Solid" })).body, /already disagreed/);
  assert.match((await c.call("answer_grade_dispute", { ...base, answer: "change" })).body, /other than Achieved/);
  assert.match((await c.call("answer_grade_dispute", { ...base, answer: "change", tier: "achieved" })).body, /other than/);
  assert.equal(c.calls.length, 0);
  await c.call("answer_grade_dispute", { ...base, answer: "keep", note: "Two were internal" });
  await c.call("answer_grade_dispute", { ...base, answer: "change", tier: "role_model" });
  assert.deepEqual(c.calls.map(([, v]) => v), [
    { userId: "u1", goalId: "g1", tier: "achieved", note: "Two were internal", periodKey: "2026" },
    { userId: "u1", goalId: "g1", tier: "role_model", note: "", periodKey: "2026" },
  ]);
  // A newer grade landed since the list was read: nothing is overwritten.
  c.setGrade({ eventId: "e9" });
  assert.match((await c.call("answer_grade_dispute", { ...base, answer: "change", tier: "role_model" })).body, /isn't disputed any more/);
  assert.equal(c.calls.length, 2);
  await c.close();
});

test("assigning: reports by default, a plan from picks, then the website's create", async () => {
  const c = await connect();
  const names = async (args: Record<string, unknown>) =>
    (await c.call("list_assignable_people", args)).body.people.map((p: { name: string }) => p.name);
  assert.deepEqual(await names({}), ["Sam"]);
  assert.deepEqual(await names({ everyone: true }), ["Sam", "Kim"]);

  const plan = {
    cadence: "weekly", periods: 13, start_date: "2027-01-03",
    fields: [{ label: "Demo done", kind: "checkbox" }, { label: "Mood", kind: "select", options: ["Low", "High"] }],
  };
  const draft = await c.call("preview_shared_goal", { title: "Weekly demo", plan });
  assert.equal(draft.isError, false, String(draft.body));
  assert.equal(draft.body.preview.plan.periodCount, 13);
  assert.equal(draft.body.preview.plan.cycleStart, "2027-01-03");
  assert.equal(draft.body.preview.fields.length, 2);
  assert.match((await c.call("preview_shared_goal", { title: "x" })).body, /Pass plan/);
  const oneOption = { ...plan, fields: [{ label: "Mood", kind: "select", options: ["Low"] }] };
  assert.match((await c.call("preview_shared_goal", { title: "x", plan: oneOption })).body, /two options/);

  const out = await c.call("assign_goal", { title: "Weekly demo", spec: draft.body.spec, assignee_ids: ["u1"] });
  assert.deepEqual(out.body.assignedTo, ["Sam"]);
  const [kind, sent] = c.calls[0] as [string, Record<string, unknown>];
  assert.equal(kind, "assign");
  assert.deepEqual(sent.assigneeIds, ["u1"]);
  await c.close();
});

test("the management half of a plan has its own periods, entries and keys", () => {
  const spec = {
    widget: "COMPOSED",
    fields: [{ id: "f1", kind: "checkbox", label: "My talk" }],
    composed: {
      cadence: "quarterly", cycleStart: "2027-01-01", cycleEnd: "2027-12-31",
      management: { cadence: "monthly", fields: [{ id: "f1", kind: "counter", label: "1:1s held" }] },
    },
  };
  const entry = (periodKey: string, f1: unknown): RawEntry => ({
    id: periodKey, ts: Date.parse("2027-01-20T00:00:00Z"), value: { periodKey, values: { f1 } }, note: null, source: "manual",
  });
  const own = [entry("2027-Q1", true), entry("mgmt::2027-01", 4)];
  const m = managementPlan(spec, own, NOW.getTime());
  const grid = planGrid(m.spec, m.entries, NOW.getTime());
  // No dates of its own: it runs inside the current quarter, as on the website.
  assert.deepEqual(grid.windows.map((w) => [w.key, w.state]), [["2027-01", "filled"], ["2027-02", "current"], ["2027-03", "future"]]);
  const jan = periodForm(m.spec, grid, pickWindow(grid, 1), m.entries);
  assert.equal(jan.fields[0]!.label, "1:1s held");
  assert.deepEqual(jan.values, { f1: 4 });
  assert.equal(asManagementEntry({ periodKey: "2027-02", values: {} }).periodKey, "mgmt::2027-02");
  assert.throws(() => managementPlan({ ...spec, composed: { cadence: "monthly" } }, [], NOW.getTime()), /no management half/);
});

test("open_assign_goal prefills the form with my reports, plus anyone already named, and saves nothing", async () => {
  const c = await connect();
  const empty = (await c.call("open_assign_goal")).body;
  assert.deepEqual(empty.people.map((x: { id: string }) => x.id), ["u1"]);
  assert.deepEqual(empty.draft, { title: "", plan: {}, assigneeIds: [] });
  const named = (await c.call("open_assign_goal", { title: "Talks", plan: { cadence: "monthly" }, assignee_ids: ["u2", "gone"] })).body;
  assert.deepEqual(named.people.map((x: { id: string }) => x.id), ["u1", "u2"]);
  assert.deepEqual(named.draft, { title: "Talks", plan: { cadence: "monthly" }, assigneeIds: ["u2"] });
  assert.equal(c.calls.length, 0);
  await c.close();
});
