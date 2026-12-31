/** The manager's read tools through a real client, with the team's data stubbed. */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpScope, User } from "../../db/types.js";
import type { McpData } from "./data.js";
import { createMcpServer } from "./server.js";
import type { PendingApproval, TeamData, TeamHealth } from "./team-data.js";
import type { McpPrincipal } from "./tokens.js";

const orgId = new ObjectId();
const me = new ObjectId();
const person = (displayName: string, managerId: ObjectId = me) =>
  ({ _id: new ObjectId(), orgId, managerId, displayName, email: `${displayName}@x`, status: "active", role: "dev" }) as unknown as User;
const ana = person("Ana");
const bo = person("Bo");
const cy = person("Cy");
const stranger = person("Stranger", new ObjectId());
const hex = (u: User) => u._id.toHexString();

function health(u: User, goals: Array<Record<string, unknown>>, summary: Record<string, unknown> = {}): TeamHealth {
  const byStatus: Record<string, number> = {};
  for (const g of goals) byStatus[String(g.status)] = (byStatus[String(g.status)] ?? 0) + 1;
  return {
    user: { id: hex(u), displayName: u.displayName, email: u.email, role: "dev", department: null, level: null },
    summary: {
      total: goals.length, graded: 0, needsSetup: 0, noTracker: 0, byStatus, worst: null, lastEntryAt: null,
      openDisputes: 0, byTier: {}, packet: null, ...summary,
    },
    groups: [{ l1: { id: "o", code: "", title: "Objective", category: "", weightage: 100 }, goals }],
  } as unknown as TeamHealth;
}
const goal = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id, code: "", title: `Goal ${id}`, status, statusLabel: status, statusTone: "mint", statusReason: null, logged: null,
  cadence: null, entryCount: 0, lastActivityAt: null, reading: null, readingAsOf: null, tier: null, aiTier: null, delegatedJudge: null, ...over,
});

const boards = new Map([
  [hex(ana), health(ana, [goal("a1", "on-pace")])],
  [hex(bo), health(bo, [goal("b2", "on-pace"), goal("b1", "behind"), goal("b3", "needs-setup", { delegatedJudge: "manager" })])],
  [hex(cy), health(cy, [goal("c1", "exceeding", {
    delegatedJudge: "manager",
    tier: { tier: "achieved", source: "manager", gradedAt: "2026-12-01T00:00:00.000Z", ack: { at: "2026-12-02T00:00:00.000Z", disagree: true, note: "I shipped it" } },
  })], { openDisputes: 1, packet: { id: "p1", submittedAt: "2026-12-03T00:00:00.000Z", state: "new" } })],
]);
const approvals: PendingApproval[] = [
  { user: { id: hex(ana), displayName: "Ana" }, goal: { id: "a1", title: "Goal a1" }, submittedAt: Date.UTC(2026, 11, 5) },
];

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const FILE = { id: "f1", name: "board.png", contentType: "image/png", size: 28, periodKey: "W0", uploadedAt: "2026-12-11T00:00:00.000Z" };
let periods = 1;

async function connect(scopes: McpScope[] = ["goals:read", "team:read"], roles = ["manager"]) {
  const reads: string[] = [];
  const team: TeamData = {
    findUser: async (q) => [ana, bo, cy, stranger].find((u) => u._id.equals(q._id)) ?? null,
    reports: async () => [ana, bo, cy],
    async health(_p, u) { reads.push(hex(u)); return boards.get(hex(u))!; },
    async goalDetail(_p, _u, goalId) { return { goal: { id: goalId, title: `Goal ${goalId}` } } as never; },
    gradeHistory: async () => ({ current: { eventId: "e1", periodKey: "2026" }, history: [{ tier: "achieved" }] }) as never,
    trend: async () => [],
    gradingProgress: async () => ({ periodKey: "2026", totals: { total: 5, graded: 1 }, reports: [{ id: hex(cy), graded: 1 }] }) as never,
    pendingApprovals: async () => approvals,
    async deliverables(_p, u, goalId) {
      reads.push(hex(u));
      return {
        goal: { id: goalId, code: "", title: "Grow", objective: "O" },
        counts: { delivered: 1, started: 0, missing: 0, late: 0, files: 1 },
        periods: Array.from({ length: periods }, (_, i) => ({
          key: `W${i}`, label: `W${i}`, title: "Report", start: "2026-12-06", end: "2026-12-12", due: "A report", dueOn: "2026-12-12", done: true,
          total: null, unit: null, fields: [{ label: "Proof", kind: "text", value: "x".repeat(900), evidence: null }], items: [], note: null, updates: 0,
          summary: "x", state: "delivered" as const, late: false, handedInAt: "2026-12-11T00:00:00.000Z", files: [FILE],
        })),
        otherFiles: [],
      };
    },
    file: async (_p, u, id) => {
      reads.push(hex(u));
      return id === FILE.id && u === ana ? { file: { ...FILE, goalId: "a1" }, bytes: PNG } : null;
    },
  };
  const principal: McpPrincipal = {
    userId: me, orgId, tokenId: new ObjectId(), scopes,
    user: { _id: me, orgId, status: "active", role: roles[0], roles } as unknown as User,
  };
  const server = createMcpServer(principal, { team } as unknown as McpData, { clientName: null, ip: null, ua: null }, { audit: async () => {} });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: Boolean(r.isError), body: r.isError ? r.content[0]!.text : JSON.parse(r.content[0]!.text) };
  };
  return { client, call, reads, principal, close: () => Promise.all([client.close(), server.close()]) };
}

const TOOLS = ["team_overview", "team_member", "team_goal", "waiting_on_me", "team_deliverables", "team_open_file"];

test("a goal says when its tracker still waits for approval", async () => {
  const c = await connect();
  const pending = await c.call("team_goal", { user_id: hex(ana), goal_id: "a1" });
  assert.equal(pending.body.awaitingApproval, true);
  assert.deepEqual([pending.body.gradeId, pending.body.gradePeriod], ["e1", "2026"]);
  const other = await c.call("team_goal", { user_id: hex(bo), goal_id: "b1" });
  assert.equal(other.body.awaitingApproval, false);
  await c.close();
});

test("the tools exist only for a manager whose token includes the team", async () => {
  for (const [scopes, roles, expected, hint] of [
    [["goals:read", "team:read"], ["manager"], true, /start with team_overview/],
    [["goals:read", "goals:write"], ["manager"], false, /tick "Include my team"/],
    [["goals:read", "team:read"], ["dev"], false, null],
  ] as Array<[McpScope[], string[], boolean, RegExp | null]>) {
    const c = await connect(scopes, roles);
    const names = (await c.client.listTools()).tools.map((t) => t.name);
    for (const n of TOOLS) assert.equal(names.includes(n), expected, n);
    const text = c.client.getInstructions() ?? "";
    if (hint) assert.match(text, hint);
    else assert.doesNotMatch(text, /This user is a manager/);
    await c.close();
  }
});

test("team_overview puts whoever needs the manager first and says why", async () => {
  const c = await connect();
  const { body } = await c.call("team_overview");
  assert.deepEqual(body.people.map((p: { name: string }) => p.name), ["Cy", "Ana", "Bo"]);
  assert.deepEqual(body.people[0].needsYou, ["1 disputed grade", "new review packet"]);
  assert.deepEqual(body.people[1].needsYou, ["1 tracker to approve"]);
  assert.deepEqual(body.people[2].needsYou, ["1 goal behind", "1 goal for you to judge"]);
  assert.deepEqual(body.totals, { people: 3, needAttention: 3, goals: 5, behind: 1, gradedByYou: 1, gradingPeriod: "2026", waitingOnYou: 4 });
  assert.equal(JSON.stringify(body).includes("@x"), false);
  await c.close();
});

test("team_member lists the weakest goals first and flags what waits on the manager", async () => {
  const c = await connect();
  const { body } = await c.call("team_member", { user_id: hex(bo) });
  assert.deepEqual(body.objectives[0].goals.map((g: { id: string }) => g.id), ["b1", "b3", "b2"]);
  assert.equal(body.objectives[0].goals[1].awaitingYourJudgement, true);
  const a = await c.call("team_member", { user_id: hex(ana) });
  assert.equal(a.body.objectives[0].goals[0].awaitingApproval, true);
  await c.close();
});

test("someone else's report is not found, and nothing of theirs is read", async () => {
  const c = await connect();
  for (const [name, args] of [["team_member", {}], ["team_goal", { goal_id: "x" }], ["team_deliverables", { goal_id: "x" }], ["team_open_file", { file_id: "f1" }]] as const) {
    const r = await c.call(name, { user_id: hex(stranger), ...args });
    assert.equal(r.isError, true);
    assert.match(r.body, /isn't on your team/);
  }
  assert.deepEqual(c.reads, []);
  await c.close();
});

test("access is checked on every call, not only when the tools are listed", async () => {
  const c = await connect();
  c.principal.scopes = ["goals:read"];
  for (const [name, args] of [["team_overview", {}], ["waiting_on_me", {}], ["team_member", { user_id: hex(ana) }]] as const) {
    assert.match((await c.call(name, args)).body, /Include my team/);
  }
  await c.close();
});

test("team_goal carries the person, the goal and the grade history", async () => {
  const c = await connect();
  const { body } = await c.call("team_goal", { user_id: hex(cy), goal_id: "c1" });
  assert.equal(body.person.name, "Cy");
  assert.equal(body.goal.id, "c1");
  assert.equal(body.gradeHistory.length, 1);
  await c.close();
});

test("waiting_on_me lists disputes, approvals, packets, then goals to judge", async () => {
  const c = await connect();
  const { body } = await c.call("waiting_on_me");
  assert.deepEqual(body.items.map((i: { kind: string; person: { name: string } }) => [i.kind, i.person.name]), [
    ["dispute", "Cy"], ["approval", "Ana"], ["packet", "Cy"], ["judgement", "Bo"],
  ]);
  assert.equal(body.items[0].detail, "I shipped it");
  assert.equal(body.items[1].since, "2026-12-05T00:00:00.000Z");
  await c.close();
});

test("team_deliverables gives each file an id and a link to the page that shows it", async () => {
  const c = await connect();
  const { body } = await c.call("team_deliverables", { user_id: hex(ana), goal_id: "a1" });
  assert.deepEqual([body.person.name, body.periods[0].askedFor, body.periods[0].files[0].id], ["Ana", "A report", "f1"]);
  assert.match(body.periods[0].files[0].link, new RegExp(`/manager/employees/${hex(ana)}/goals/a1\\?file=f1$`));
  periods = 60;
  const long = await c.call("team_deliverables", { user_id: hex(ana), goal_id: "a1" });
  periods = 1;
  assert.ok(long.body.earlier > 0);
  assert.equal(long.body.periods.length + long.body.earlier, 60);
  await c.close();
});

test("team_open_file hands over the picture, only for that person's own file", async () => {
  const c = await connect();
  const r = (await c.client.callTool({ name: "team_open_file", arguments: { user_id: hex(ana), file_id: "f1" } })) as { content: Array<{ type: string; mimeType?: string }> };
  assert.deepEqual(r.content.map((x) => x.mimeType ?? x.type), ["text", "image/png"]);
  assert.match((await c.call("team_open_file", { user_id: hex(bo), file_id: "f1" })).body, /No such file/);
  await c.close();
});

test("a file from an engagement whose documents can't go to an AI isn't opened", async () => {
  const c = await connect();
  const before = process.env.AI_DOCUMENT_UPLOAD_ENGAGEMENTS;
  process.env.AI_DOCUMENT_UPLOAD_ENGAGEMENTS = "none";
  try {
    const r = (await c.client.callTool({ name: "team_open_file", arguments: { user_id: hex(ana), file_id: "f1" } })) as { content: Array<{ type: string; text?: string }> };
    assert.equal(r.content.length, 1);
    const body = JSON.parse(r.content[0]!.text!);
    assert.equal(body.readable, false);
    assert.match(body.link, /file=f1$/);
  } finally {
    if (before === undefined) delete process.env.AI_DOCUMENT_UPLOAD_ENGAGEMENTS;
    else process.env.AI_DOCUMENT_UPLOAD_ENGAGEMENTS = before;
  }
  await c.close();
});
