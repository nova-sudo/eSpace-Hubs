/**
 * The tools that keep a record right, through a real client with the data
 * and write layers stubbed: deleting an entry, removing starred work,
 * attaching a file, notes, settings, GitHub links and shared goals.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { GoalL1, McpScope, User } from "../../db/types.js";
import type { ResolvedNotificationPrefs } from "../../lib/notifications.js";
import type { McpData, RawEntry } from "./data.js";
import type { McpManagerActions } from "./manager-actions.js";
import { createMcpServer } from "./server.js";
import { rehearse } from "./rehearse.js";
import { entryInWords } from "./submissions.js";
import type { McpPrincipal } from "./tokens.js";
import type { McpWrites } from "./writes.js";

const NOW = new Date("2027-02-15T10:00:00Z");
const l2 = (id: string, title: string) => ({ id, code: "", title, description: "", rubric: "", weightage: 50, priority: "", startDate: "", dueDate: "", category: "eng" });
const root = (id: string, l2s: unknown[]) => ({ id, code: "", title: id, description: "", rubric: "", weightage: 100, category: "eng", l2s }) as unknown as GoalL1;

const PLAN = {
  widget: "COMPOSED", label: "PDP", cadence: "monthly", assumption: "", needsConfirm: false,
  approval: { status: "approved" },
  composed: {
    cadence: "monthly", cycleStart: "2027-01-01", cycleEnd: "2027-06-30",
    fields: [{ id: "done", kind: "checkbox", label: "Done" }],
  },
};

async function connect(options: { scopes?: McpScope[]; role?: string; source?: string } = {}) {
  const calls: Array<[string, unknown]> = [];
  const role = options.role ?? "manager";
  let prefs: ResolvedNotificationPrefs = { muted: ["goal_stale"], email: true };
  let note = "Shipped the API";
  let entries = [
    { id: "e2", goalId: "count", ts: new Date("2027-02-10T10:00:00Z"), value: 30, note: "typo", source: options.source ?? "manual" },
    { id: "e1", goalId: "count", ts: new Date("2027-02-03T10:00:00Z"), value: 3, note: "", source: "mcp" },
  ] as unknown as RawEntry[];
  const data = {
    goalTree: async () => ({ l1s: [root("o", [l2("count", "Code reviews"), l2("plan", "PDP")])], assigned: [root("asg__root", [l2("asg_1", "Security")])], updatedAt: null }),
    goalSpec: async (_p: unknown, id: string) => (id === "plan" ? PLAN : { widget: "COUNTER", cadence: "weekly" }),
    goalInputs: async (_p: unknown, id: string) => (id === "count" ? entries : []),
    managerNotes: async () => [{ id: "n", body: "Nice demo", managerName: "Mona", createdAt: "a", updatedAt: null }],
    reviewPackets: async () => [{ id: "k", submittedAt: "a", goalCount: 4, managerName: "Mona" }],
    notificationPrefs: async () => prefs,
    githubStatus: async () => [],
    team: {},
  } as unknown as McpData;
  const writes = {
    async deleteEntry(_p: unknown, goalId: string, id: string) {
      calls.push(["delete", [goalId, id]]);
      entries = entries.filter((e) => e.id !== id);
      return true;
    },
    unstarEvidence: async (_p: unknown, id: string) => ({ id, ref: "!41", title: "Cache it" }),
    async noteSnapshot(_p: unknown, week: string, change: (now: string) => string) {
      note = change(note);
      return { week, note };
    },
    async setNotificationPrefs(_p: unknown, change: (now: ResolvedNotificationPrefs) => Partial<ResolvedNotificationPrefs>) {
      const next = change(prefs);
      prefs = { muted: next.muted ?? prefs.muted, email: next.email ?? prefs.email };
      return prefs;
    },
    unlinkIssue: async (_p: unknown, id: string) => ({ id, issueNumber: 7 }),
    republishIssue: async (_p: unknown, id: string) => ({ id: `${id}-new`, issueNumber: 8 }),
    async attachFile(_p: unknown, input: { bytes: Buffer }) {
      calls.push(["attach", { ...input, bytes: input.bytes.toString() }]);
      return { id: "f", name: "slides.pdf" };
    },
  } as unknown as McpWrites;
  const saved = (id: string, input: { body?: string; visibility?: string }) => ({
    report: "Sam", note: { id, body: input.body ?? "Old", visibility: input.visibility ?? "private", createdAt: "a", updatedAt: null },
  });
  const manager = {
    notes: async () => ({ report: "Sam", notes: [saved("n1", {}).note] }),
    async saveNote(_p: unknown, userId: string, noteId: string | null, input: Record<string, string>) {
      calls.push(["note", { userId, noteId, ...input }]);
      return saved(noteId ?? "new", input);
    },
    removeNote: async () => ({ report: "Sam" }),
    sharedGoals: async () => [{ id: "s1", title: "Security", code: null, people: 3, createdAt: "a" }],
    archiveSharedGoal: async () => ({ title: "Security", people: 3 }),
  } as unknown as McpManagerActions;
  const principal: McpPrincipal = {
    userId: new ObjectId(), orgId: new ObjectId(), tokenId: new ObjectId(),
    user: { status: "active", role, roles: [role] } as unknown as User,
    scopes: options.scopes ?? ["goals:read", "goals:write", "team:read", "team:write"],
  };
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, { audit: async () => {}, writes, manager, now: () => NOW });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    const text = r.content[0]!.text;
    return { error: r.isError ? text : null, body: (r.isError ? {} : JSON.parse(text)) as Record<string, any> };
  };
  const names = (await client.listTools()).tools.map((t) => t.name);
  const refused = (name: string, args: Record<string, unknown>) => rehearse({ principal, data, writes, manager, now: () => NOW }, name, args);
  return { call, calls, names, refused };
}

test("a read-only connection can look but not change", async () => {
  const { names } = await connect({ scopes: ["goals:read", "team:read"] });
  for (const n of ["list_entries", "my_manager_notes", "my_review_packets", "notification_settings", "list_report_notes", "list_shared_goals"]) assert.ok(names.includes(n), n);
  for (const n of [
    "delete_entry", "unstar_evidence", "add_snapshot_note", "update_notification_settings", "unlink_github_issue", "republish_github_issue",
    "open_file_picker", "attach_file", "add_report_note", "update_report_note", "delete_report_note", "archive_shared_goal",
  ]) assert.ok(!names.includes(n), n);
});

test("someone without a team gets no manager notes", async () => {
  const { names } = await connect({ role: "dev" });
  for (const n of ["list_report_notes", "add_report_note", "list_shared_goals", "archive_shared_goal"]) assert.ok(!names.includes(n), n);
});

test("an entry is found, deleted, and told back in words", async () => {
  const { call, calls } = await connect();
  const { body } = await call("list_entries", { goal_id: "count" });
  assert.deepEqual(body.entries.map((e: { id: string }) => e.id), ["e2", "e1"]);
  assert.match(body.entries[0].entry, /2027-02-10.*30.*typo/);
  const gone = await call("delete_entry", { goal_id: "count", entry_id: "e2" });
  assert.match(gone.body.entry, /30.*typo/);
  assert.deepEqual(calls, [["delete", ["count", "e2"]]]);
  assert.equal(entryInWords({ widget: "DATE_LOG" }, { ts: NOW, value: "2027-02-01T10:00:00.000Z", note: "1:1" } as unknown as RawEntry), "2027-02-01 (1:1)");
  assert.match((await call("delete_entry", { goal_id: "count", entry_id: "e2" })).error!, /No entry with that id/);
  assert.match((await call("delete_entry", { goal_id: "nope", entry_id: "e1" })).error!, /No goal/);
  assert.equal((await call("list_entries", { goal_id: "asg_1" })).body.canDelete, false);
});

test("an entry that came from GitHub stays", async () => {
  const { call, calls } = await connect({ source: "github" });
  assert.match((await call("delete_entry", { goal_id: "count", entry_id: "e2" })).error!, /came from a closed GitHub issue/);
  assert.deepEqual(calls, []);
});

test("a snapshot note is added under the old one, and replaces it only when asked", async () => {
  const { call } = await connect();
  assert.equal((await call("add_snapshot_note", { week: "W06-2027", note: "On call" })).body.note, "Shipped the API\nOn call");
  assert.equal((await call("add_snapshot_note", { week: "W06-2027", note: "Only this", replace: true })).body.note, "Only this");
  assert.match((await call("add_snapshot_note", { week: "W06-2027", note: "x".repeat(8000) })).error!, /8000 characters/);
});

test("notification settings change only what was named, and keep the ones someone waits for", async () => {
  const { call } = await connect();
  const { body } = await call("update_notification_settings", { mute: ["goal_due_soon"], unmute: ["goal_stale"] });
  assert.deepEqual([body.muted, body.email], [["goal_due_soon"], true]);
  assert.deepEqual((await call("update_notification_settings", { email: false })).body.muted, ["goal_due_soon"]);
  const fixed = (await call("notification_settings")).body.alwaysOn[0];
  assert.match((await call("update_notification_settings", { mute: [fixed] })).error!, /Can't be muted/);
  assert.match((await call("update_notification_settings")).error!, /Say what/);
});

test("a file goes with a period that has begun", async () => {
  const { call, calls } = await connect();
  const { body } = await call("open_file_picker", { goal_id: "plan" });
  const [period] = body.forms[0].fields;
  assert.equal(period.options.length, 2);
  assert.equal(period.value, period.options[1].value);
  const file = { filename: "slides.pdf", content_base64: Buffer.from("hello").toString("base64") };
  assert.equal((await call("attach_file", { goal_id: "plan", period_key: period.value, file })).body.file, "slides.pdf");
  assert.deepEqual(calls, [["attach", { goalId: "plan", periodKey: period.value, name: "slides.pdf", bytes: "hello" }]]);
  assert.match((await call("attach_file", { goal_id: "plan", period_key: "2027-06", file })).error!, /Pick the period/);
  assert.match((await call("open_file_picker", { goal_id: "plan", period: 5 })).error!, /hasn't started/);
  assert.match((await call("open_file_picker", { goal_id: "count" })).error!, /logged once/);
});

test("a 1:1 note is private unless the manager shares it", async () => {
  const { call, calls } = await connect();
  assert.equal((await call("add_report_note", { user_id: "u1", note: "Ask about the course" })).body.note.sharedWithReport, false);
  await call("update_report_note", { user_id: "u1", note_id: "n1", share: true });
  assert.deepEqual(calls, [
    ["note", { userId: "u1", noteId: null, body: "Ask about the course", visibility: "private" }],
    ["note", { userId: "u1", noteId: "n1", visibility: "shared-with-report" }],
  ]);
  assert.match((await call("update_report_note", { user_id: "u1", note_id: "n1" })).error!, /Say what to change/);
  assert.equal((await call("delete_report_note", { user_id: "u1", note_id: "n1" })).body.deleted, true);
});

test("the rest answers with what it did", async () => {
  const { call } = await connect();
  assert.deepEqual((await call("unstar_evidence", { evidence_id: "mr-1" })).body, { removed: true, ref: "!41", title: "Cache it" });
  assert.equal((await call("unlink_github_issue", { link_id: "l" })).body.issue.issueNumber, 7);
  assert.equal((await call("republish_github_issue", { link_id: "l" })).body.issue.id, "l-new");
  assert.equal((await call("my_manager_notes")).body.notes[0].from, "Mona");
  assert.equal((await call("my_review_packets")).body.packets.length, 1);
  assert.equal((await call("list_shared_goals")).body.goals[0].people, 3);
  assert.deepEqual((await call("archive_shared_goal", { shared_goal_id: "s1" })).body, { archived: true, title: "Security", people: 3 });
});

test("the check before a confirmation knows the manager's tools, and saves nothing", async () => {
  const { refused, calls } = await connect();
  assert.equal(await refused("add_report_note", { user_id: "u1", note: "Great demo" }), null);
  assert.equal(await refused("update_report_note", { user_id: "u1", note_id: "n1", note: "New" }), null);
  assert.equal(await refused("delete_report_note", { user_id: "u1", note_id: "n1" }), null);
  assert.equal(await refused("archive_shared_goal", { shared_goal_id: "s1" }), null);
  assert.match((await refused("delete_report_note", { user_id: "u1", note_id: "zz" }))!, /No note/);
  assert.match((await refused("archive_shared_goal", { shared_goal_id: "zz" }))!, /No shared goal/);
  assert.equal(await refused("delete_entry", { goal_id: "count", entry_id: "e2" }), null);
  assert.deepEqual(calls, []);
});
