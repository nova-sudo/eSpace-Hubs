/**
 * MCP server, phase 1: token helpers, the pure result shaping, and every
 * tool exercised through a real MCP client over an in-memory transport
 * against stubbed data (no Mongo).
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { User } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { GoalHealth, GoalTreeView, McpData } from "./data.js";
import { createMcpServer } from "./server.js";
import {
  MCP_TOKEN_PREFIX,
  generateMcpToken,
  hashMcpToken,
  isTokenUsable,
  isUserAllowed,
  parseBearerToken,
  type McpPrincipal,
} from "./tokens.js";
import { goalHealthView, goalListView, whatsNext } from "./views.js";

// ─── tokens ──────────────────────────────────────────────────────────

test("generated tokens carry the prefix, hash stably, and keep a short display prefix", () => {
  const t = generateMcpToken();
  assert.ok(t.plaintext.startsWith(MCP_TOKEN_PREFIX));
  assert.equal(t.hash, hashMcpToken(t.plaintext));
  assert.ok(t.plaintext.startsWith(t.prefix));
  assert.ok(t.prefix.length < t.plaintext.length - 32);
  assert.notEqual(generateMcpToken().plaintext, t.plaintext);
});

test("parseBearerToken accepts only Bearer esh_mcp_ tokens", () => {
  const { plaintext } = generateMcpToken();
  assert.equal(parseBearerToken(`Bearer ${plaintext}`), plaintext);
  assert.equal(parseBearerToken(`bearer   ${plaintext}  `), plaintext);
  assert.equal(parseBearerToken(plaintext), null);
  assert.equal(parseBearerToken("Bearer some-companion-token-0123456789abcdef0123456789"), null);
  assert.equal(parseBearerToken(`Bearer ${MCP_TOKEN_PREFIX}short`), null);
  assert.equal(parseBearerToken(undefined), null);
  assert.equal(parseBearerToken(["Bearer x"]), null);
});

test("revoked or expired tokens and inactive users are refused", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  assert.equal(isTokenUsable({ revokedAt: null, expiresAt: null }, now), true);
  assert.equal(isTokenUsable({ revokedAt: null, expiresAt: new Date("2026-12-22") }, now), true);
  assert.equal(isTokenUsable({ revokedAt: null, expiresAt: new Date("2026-12-20") }, now), false);
  assert.equal(isTokenUsable({ revokedAt: new Date("2026-12-01"), expiresAt: null }, now), false);
  assert.equal(isUserAllowed({ status: "active" }), true);
  for (const status of ["disabled", "invited", "pending_email", "pending_admin"] as const) {
    assert.equal(isUserAllowed({ status }), false, status);
  }
});

// ─── fixtures ────────────────────────────────────────────────────────

const tree: GoalTreeView = {
  l1s: [
    {
      id: "o1",
      code: "O1",
      title: "Delivery",
      description: "",
      rubric: "",
      weightage: 60,
      category: "",
      l2s: [
        { id: "g1", code: "G1", title: "Ship the API", description: "", rubric: "", weightage: 50, priority: "high", startDate: "", dueDate: "2026-12-25", category: "" },
        { id: "g2", code: "G2", title: "Review turnaround", description: "", rubric: "", weightage: 50, priority: "", startDate: "", dueDate: "2027-06-30", category: "" },
        { id: "g3", code: "G3", title: "Docs", description: "", rubric: "", weightage: 0, priority: "", startDate: "", dueDate: "2026-12-19", category: "" },
      ],
    },
  ],
  assigned: [],
  updatedAt: "2026-12-01T00:00:00.000Z",
};

function row(id: string, title: string, status: string, statusReason: string | null) {
  return {
    id, code: id.toUpperCase(), title, category: "", status, statusLabel: status, statusTone: "neutral",
    statusReason, logged: null, cadence: "weekly", readiness: "ready", kindLabel: null, variant: "manual",
    delegatedJudge: null, entryCount: 3, lastActivityAt: null, reading: null, readingAsOf: null, tier: null, aiTier: null,
  };
}

const health = {
  user: { id: "u", displayName: "Dev", email: "d@x", role: "dev", department: null, level: null },
  summary: {
    total: 3, graded: 0, needsSetup: 0, noTracker: 0, delegatedToYou: 0, noData: 1, auto: 0, tracking: 0,
    byStatus: { "on-pace": 1, "not-logged": 1, behind: 1 }, worst: null, lastEntryAt: null, openDisputes: 0,
    byTier: { not_achieved: 0, achieved: 0, over_achieved: 0, role_model: 0 }, packet: null,
  },
  groups: [
    {
      l1: { id: "o1", code: "O1", title: "Delivery", category: "", weightage: 60 },
      goals: [
        row("g1", "Ship the API", "on-pace", null),
        row("g2", "Review turnaround", "not-logged", "Nothing logged for 2 weeks"),
        row("g3", "Docs", "behind", "1 of 4 weeks"),
      ],
    },
  ],
} as unknown as GoalHealth;

// ─── views ───────────────────────────────────────────────────────────

test("goalListView flattens the tree and counts goals", () => {
  const v = goalListView(tree, true);
  assert.equal(v.totals.objectives, 1);
  assert.equal(v.totals.goals, 3);
  assert.deepEqual(v.objectives[0]!.goals.map((g) => g.id), ["g1", "g2", "g3"]);
});

const delegated = (id: string, title: string) => ({ ...row(id, title, "needs-setup", null), readiness: "delegated" });
const withGoals = (goals: unknown[], byStatus = {}) =>
  ({ ...health, summary: { ...health.summary, byStatus }, groups: [{ ...health.groups[0]!, goals }] }) as unknown as GoalHealth;

test("goalHealthView gives a delegated goal its own status, apart from the ones that need setup", () => {
  const v = goalHealthView(withGoals([delegated("g1", "Restore"), row("g2", "Docs", "needs-setup", null)], { "needs-setup": 2 }));
  assert.deepEqual(v.objectives[0]!.goals.map((g) => [g.status, g.statusLabel]), [["delegated", "Delegated"], ["needs-setup", "needs-setup"]]);
  assert.deepEqual(v.summary.byStatus, { "needs-setup": 1, delegated: 1 });
  assert.deepEqual(goalHealthView(withGoals([delegated("g1", "Restore")], { "needs-setup": 1 })).summary.byStatus, { delegated: 1 });
});

test("whatsNext leaves out a delegated goal, even when it is due", () => {
  const out = whatsNext({ health: withGoals([delegated("g1", "Ship the API"), row("g3", "Docs", "needs-setup", null)]), tree, unreadNotifications: 0, now: new Date("2026-12-21T10:00:00Z"), limit: 10 });
  assert.deepEqual(out.actions.map((a) => [a.kind, a.goalId]), [["status", "g3"]]);
});

test("whatsNext puts worst status first, then due dates, then notifications, without repeats", () => {
  const out = whatsNext({ health, tree, unreadNotifications: 2, now: new Date("2026-12-21T10:00:00Z"), limit: 10 });
  assert.deepEqual(
    out.actions.map((a) => [a.kind, a.goalId]),
    [["status", "g3"], ["status", "g2"], ["due", "g1"], ["notifications", null]],
  );
  assert.equal(out.actions[2]!.message, "Due in 4 days.");
  assert.equal(out.actions[3]!.message, "2 unread notifications.");
  assert.equal(out.more, 0);
});

test("whatsNext respects the limit and reports the rest", () => {
  const out = whatsNext({ health, tree, unreadNotifications: 0, now: new Date("2026-12-21T10:00:00Z"), limit: 1 });
  assert.equal(out.actions.length, 1);
  assert.equal(out.more, 2);
});

test("whatsNext reports overdue goals that are not already flagged", () => {
  const calm = { ...health, groups: [{ ...health.groups[0]!, goals: [row("g1", "Ship the API", "on-pace", null)] }] } as unknown as GoalHealth;
  const out = whatsNext({ health: calm, tree, unreadNotifications: 0, now: new Date("2026-12-21T10:00:00Z"), limit: 10 });
  assert.deepEqual(out.actions.map((a) => [a.goalId, a.message]), [["g3", "Overdue by 2 days."], ["g1", "Due in 4 days."]]);
});

test("whatsNext marks automatic goals, which have nothing to log", () => {
  const goals = [{ ...row("g1", "Ship the API", "exceeding", null), variant: "auto" }, { ...row("g3", "Docs", "behind", null), variant: "auto" }, row("g2", "Review turnaround", "behind", null)];
  const auto = { ...health, groups: [{ ...health.groups[0]!, goals }] } as unknown as GoalHealth;
  const out = whatsNext({ health: auto, tree, unreadNotifications: 0, now: new Date("2026-12-21T10:00:00Z"), limit: 10 });
  assert.deepEqual(out.actions.map((a) => [a.goalId, a.kind, a.automatic]), [["g3", "status", true], ["g2", "status", undefined], ["g1", "due", true]]);
});

// ─── tools through a real MCP client ────────────────────────────────

const principal: McpPrincipal = {
  userId: new ObjectId(),
  orgId: new ObjectId(),
  user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
  tokenId: new ObjectId(),
  scopes: ["goals:read"],
};

const seen: Array<{ fn: string; userId: string }> = [];
const data: McpData = {
  async goalTree(p) { seen.push({ fn: "goalTree", userId: p.userId.toHexString() }); return tree; },
  async goalHealth() { return health; },
  async goalInputs() { return []; },
  async goalContextAnswers() { return {}; },
  async goalDetail(_p, goalId) {
    if (goalId !== "g1") throw new HttpError(404, "not_found", "No such goal for this report.");
    return { goal: { id: "g1", title: "Ship the API" } } as never;
  },
  async goalSpec() { return null; },
  async listEvidence(_p, limit) { return [{ id: "mr-1", kind: "merged-pr", ref: "!1", title: "PR", date: "Dec 1", impact: "", starredAt: "2026-12-01T00:00:00.000Z" }].slice(0, limit); },
  async listSnapshots() { return []; },
  async listNotifications(_p, unreadOnly) { return unreadOnly ? [] : [{ id: "n", kind: "x", title: "t", body: "b", createdAt: "2026-12-01T00:00:00.000Z", read: true }]; },
  async countUnreadNotifications() { return 0; },
  async listPastCycles() { return []; },
  async pastCycle() { return null; },
};

async function connect() {
  const audits: Array<{ action: string; targetId?: string | null; after?: unknown }> = [];
  const server = createMcpServer(principal, data, { clientName: "test", ip: null, ua: null }, {
    now: () => new Date("2026-12-21T10:00:00Z"),
    audit: async (entry) => { audits.push(entry); },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, audits, close: () => Promise.all([client.close(), server.close()]) };
}

function parse(result: unknown): unknown {
  const r = result as { content: Array<{ type: string; text: string }> };
  return JSON.parse(r.content[0]!.text);
}

test("without agents, lists the fifteen read-only tools", async () => {
  const { client, close } = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    [
      "check_goal_plan", "compare_cycles", "gap_to_next_tier", "get_goal", "get_period", "goal_health", "list_evidence",
      "list_goals", "list_notifications", "list_past_cycles", "list_snapshots", "preview_tracker", "progress_report", "read_plan_document", "whats_next",
    ],
  );
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
  await close();
});

test("tools read the principal's data and write one audit row per call", async () => {
  const { client, audits, close } = await connect();
  const goals = parse(await client.callTool({ name: "list_goals", arguments: {} })) as { totals: { goals: number } };
  assert.equal(goals.totals.goals, 3);
  assert.equal(seen.at(-1)!.userId, principal.userId.toHexString());

  const next = parse(await client.callTool({ name: "whats_next", arguments: { limit: 2 } })) as { actions: unknown[]; more: number };
  assert.equal(next.actions.length, 2);
  assert.equal(next.more, 1);

  const ev = parse(await client.callTool({ name: "list_evidence", arguments: {} })) as { evidence: unknown[] };
  assert.equal(ev.evidence.length, 1);

  await new Promise((r) => setImmediate(r));
  assert.deepEqual(audits.map((a) => [a.action, a.targetId]), [
    ["mcp.tool_call", "list_goals"],
    ["mcp.tool_call", "whats_next"],
    ["mcp.tool_call", "list_evidence"],
  ]);
  assert.equal((audits[0]!.after as { ok: boolean }).ok, true);
  await close();
});

test("a missing goal comes back as a tool error, not a crash", async () => {
  const { client, audits, close } = await connect();
  const res = (await client.callTool({ name: "get_goal", arguments: { goal_id: "nope" } })) as { isError?: boolean; content: Array<{ text: string }> };
  assert.equal(res.isError, true);
  assert.match(res.content[0]!.text, /No such goal/);
  await new Promise((r) => setImmediate(r));
  assert.equal((audits[0]!.after as { ok: boolean }).ok, false);
  await close();
});

test("arguments outside the schema are rejected", async () => {
  const { client, close } = await connect();
  const res = (await client.callTool({ name: "whats_next", arguments: { limit: 500 } })) as { isError?: boolean };
  assert.equal(res.isError, true);
  await close();
});
