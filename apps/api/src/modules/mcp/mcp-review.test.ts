/**
 * Grades, notifications and GitHub publishing over MCP, through a real
 * client with the data and write layers stubbed in memory.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { GoalL1, User } from "../../db/types.js";
import type { GoalTreeView, McpData } from "./data.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";
import type { McpWrites } from "./writes.js";

const tree: GoalL1[] = [
  {
    id: "o1", code: "", title: "Growth", description: "", rubric: "", weightage: 100, category: "eng",
    l2s: [{ id: "plan", code: "", title: "PDP", description: "", rubric: "", weightage: 100, priority: "", startDate: "", dueDate: "", category: "eng" }],
  },
];

function setup(scopes: McpPrincipal["scopes"]) {
  const calls: Array<[string, unknown]> = [];
  let unread = 3;
  const data = {
    goalTree: async (): Promise<GoalTreeView> => ({ l1s: tree, assigned: [], updatedAt: null }),
    countUnreadNotifications: async () => unread,
    async myGrades(_p: McpPrincipal, goalId: string | null) {
      calls.push(["myGrades", goalId]);
      return { grades: [{ goalId: "plan", tier: "achieved" }], history: goalId ? [] : null, current: null };
    },
    async githubStatus(_p: McpPrincipal, goalId: string | null) {
      calls.push(["githubStatus", goalId]);
      return [{ goalId: "plan", title: "PDP", code: null, periods: [] }];
    },
  } as unknown as McpData;
  const noop = async () => { throw new Error("unused"); };
  const writes: McpWrites = {
    editTree: noop, appendReading: noop, upsertEvidence: noop, putContext: noop,
    saveTracker: noop, replaceTree: noop, removeTracker: noop,
    async acknowledgeGrade(_p, goalId, input) {
      calls.push(["ack", { goalId, ...input }]);
      return { tier: "achieved", ack: { disagree: input.disagree } };
    },
    async markNotificationsRead(_p, ids) {
      calls.push(["markRead", ids]);
      const n = ids ? ids.length : unread;
      unread -= n;
      return n;
    },
    async publishToGithub(_p, goalId, repo, periodIndexes) {
      calls.push(["publish", { goalId, repo, periodIndexes }]);
      return { created: 2, adopted: 0, skipped: 1, remaining: 0, links: [] };
    },
  };
  const principal: McpPrincipal = {
    userId: new ObjectId(),
    orgId: new ObjectId(),
    user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
    tokenId: new ObjectId(),
    scopes,
  };
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, { audit: async () => {}, writes });
  return { server, calls };
}

async function connect(scopes: McpPrincipal["scopes"] = ["goals:read", "goals:write"]) {
  const s = setup(scopes);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([s.server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: Boolean(r.isError), body: r.isError ? r.content[0]!.text : JSON.parse(r.content[0]!.text) };
  };
  return { ...s, client, call, close: () => Promise.all([client.close(), s.server.close()]) };
}

test("read tokens get my_grades and github_status; write tools need a write token", async () => {
  const ro = await connect(["goals:read"]);
  const names = (await ro.client.listTools()).tools.map((t) => t.name);
  assert.ok(names.includes("my_grades") && names.includes("github_status"));
  for (const n of ["acknowledge_grade", "mark_notifications_read", "publish_to_github"]) assert.ok(!names.includes(n), n);
  await ro.close();
});

test("my_grades and github_status read through the data layer", async () => {
  const c = await connect();
  assert.equal((await c.call("my_grades", {})).body.grades[0].tier, "achieved");
  assert.deepEqual((await c.call("my_grades", { goal_id: "plan" })).body.history, []);
  assert.equal((await c.call("github_status", { goal_id: "plan" })).body.goals[0].title, "PDP");
  assert.deepEqual(c.calls.map(([k, v]) => [k, v]), [["myGrades", null], ["myGrades", "plan"], ["githubStatus", "plan"]]);
  await c.close();
});

test("acknowledge_grade: seen, or a dispute that needs a reason", async () => {
  const c = await connect();
  const seen = await c.call("acknowledge_grade", { goal_id: "plan", note: "ignored" });
  assert.equal(seen.body.disputed, false);
  assert.deepEqual(c.calls[0], ["ack", { goalId: "plan", disagree: false, note: "" }]);
  assert.match((await c.call("acknowledge_grade", { goal_id: "plan", disagree: true })).body, /Say why/);
  const dispute = await c.call("acknowledge_grade", { goal_id: "plan", disagree: true, note: " Shipped 3 talks " });
  assert.equal(dispute.body.disputed, true);
  assert.deepEqual(c.calls[1], ["ack", { goalId: "plan", disagree: true, note: "Shipped 3 talks" }]);
  assert.match((await c.call("acknowledge_grade", { goal_id: "nope" })).body, /No goal/);
  await c.close();
});

test("mark_notifications_read takes ids or all", async () => {
  const c = await connect();
  assert.match((await c.call("mark_notifications_read", {})).body, /Pass ids/);
  const some = await c.call("mark_notifications_read", { ids: ["a"] });
  assert.deepEqual(some.body, { marked: 1, unread: 2 });
  const all = await c.call("mark_notifications_read", { all: true });
  assert.deepEqual(all.body, { marked: 2, unread: 0 });
  await c.close();
});

test("publish_to_github normalizes the repo and sends 0-based periods", async () => {
  const c = await connect();
  const out = await c.call("publish_to_github", { goal_id: "plan", repo: "https://github.com/acme/app", periods: [1, 3] });
  assert.equal(out.isError, false);
  assert.equal(out.body.created, 2);
  assert.deepEqual(c.calls[0], ["publish", { goalId: "plan", repo: "acme/app", periodIndexes: [0, 2] }]);
  assert.match((await c.call("publish_to_github", { goal_id: "plan", repo: "not a repo" })).body, /owner\/name/);
  await c.close();
});
