/**
 * In-chat forms: the form models, the arguments their buttons build (run
 * against the real tools through a real client, with data and writes
 * stubbed in memory), and the evidence picker's provider reads.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { GoalL1, User } from "../../db/types.js";
import type { GoalTreeView, McpData, RawEntry } from "./data.js";
import { buildArgs, type FormModel } from "./form-model.js";
import { contextForm, goalForm, logForm, trackerSetupForm } from "./forms.js";
import { fromGithubSearch, fromGitlabList, loadRecentWork, NO_WORK, type RecentWork } from "./recent-work.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";
import type { EvidenceInput, McpWrites, ReadingInput } from "./writes.js";

const NOW = new Date("2027-02-15T10:00:00Z");
const G = { id: "g", title: "Goal" };

const l2 = (id: string, title: string, weightage = 50) => ({
  id, code: "", title, description: "", rubric: "", weightage, priority: "" as const, startDate: "", dueDate: "", category: "eng",
});
const tree = (): GoalL1[] => [
  {
    id: "o1", code: "", title: "Growth", description: "", rubric: "", weightage: 60, category: "eng",
    l2s: [l2("count", "Mentoring", 30), l2("plan", "PDP", 40), l2("list", "Certs", 10), l2("bare", "New thing", 5), l2("ctx", "Labels", 5)],
  },
];

const SPECS: Record<string, Record<string, unknown>> = {
  count: { widget: "COUNTER", manual: { prompt: "Sessions run", unit: "sessions" } },
  list: { widget: "MILESTONE", manual: { items: ["AWS", "GCP"] } },
  ctx: {
    widget: "LABEL_SHARE",
    context: { required: true, questions: [{ id: "labels", prompt: "Which labels?", kind: "label_select" }] },
  },
  plan: {
    widget: "COMPOSED",
    approval: { status: "approved" },
    composed: { cadence: "monthly", cycleStart: "2027-01-01", cycleEnd: "2027-03-31", periods: [{ key: "a", label: "Kickoff" }, { key: "b", label: "Build" }, { key: "c", label: "Ship" }] },
    fields: [
      { id: "talk", kind: "checkbox", label: "Gave talk" },
      { id: "lvl", kind: "select", label: "Level", options: ["Low", "High"] },
      { id: "prs", kind: "number", label: "PRs", source: { template: "x" } },
    ],
  },
};

function setup(over: { entries?: Record<string, RawEntry[]>; work?: RecentWork; scopes?: McpPrincipal["scopes"] } = {}) {
  let l1s = tree();
  const readings: ReadingInput[] = [];
  const evidence: EvidenceInput[] = [];
  const contexts: unknown[] = [];
  const row = (id: string, title: string, status: string) => ({ id, title, status, statusLabel: status, statusReason: null });
  const data = {
    goalTree: async (): Promise<GoalTreeView> => ({ l1s, assigned: [], updatedAt: null }),
    goalSpec: async (_p: McpPrincipal, id: string) => SPECS[id] ?? null,
    goalInputs: async (_p: McpPrincipal, id: string) => over.entries?.[id] ?? [],
    goalContextAnswers: async () => ({}),
    goalHealth: async () => ({
      groups: [{
        goals: [
          row("bare", "New thing", "unclassified"),
          row("ctx", "Labels", "needs-setup"),
          { ...row("judged", "Restore", "needs-setup"), readiness: "delegated" },
          row("list", "Certs", "on-pace"),
          row("count", "Mentoring", "not-logged"),
          row("plan", "PDP", "behind"),
        ],
      }],
    }),
    listEvidence: async () => [{ id: "mr-gh-1", impact: "Faster builds" }],
    recentWork: async () => over.work ?? NO_WORK,
  } as unknown as McpData;
  const noop = async () => { throw new Error("unused"); };
  const writes = {
    saveTracker: noop, replaceTree: noop, removeTracker: noop,
    editTree: async (_p: McpPrincipal, edit: (x: GoalL1[]) => { l1s: GoalL1[]; result: unknown }) => {
      const out = edit(l1s);
      l1s = out.l1s;
      return out.result;
    },
    appendReading: async (_p: McpPrincipal, r: ReadingInput) => { readings.push(r); return { id: "e1" }; },
    upsertEvidence: async (_p: McpPrincipal, e: EvidenceInput) => { evidence.push(e); return { created: e.id !== "mr-gh-1" }; },
    putContext: async (_p: McpPrincipal, id: string, answers: unknown) => { contexts.push({ id, answers }); },
  } as unknown as McpWrites;
  const principal: McpPrincipal = {
    userId: new ObjectId(), orgId: new ObjectId(), tokenId: new ObjectId(),
    user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
    scopes: over.scopes ?? ["goals:read", "goals:write"],
  };
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, { audit: async () => {}, writes, now: () => NOW });
  return { server, readings, evidence, contexts, tree: () => l1s };
}

async function connect(over: Parameters<typeof setup>[0] = {}) {
  const s = setup(over);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([s.server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: Boolean(r.isError), body: r.isError ? r.content[0]!.text : JSON.parse(r.content[0]!.text) };
  };
  /** Press a form's button with what the user entered. */
  const press = (form: FormModel, input: Record<string, unknown>, action = 0) => {
    const { args, missing } = buildArgs(form, form.actions[action]!, input);
    assert.deepEqual(missing, []);
    return call(form.actions[action]!.tool, args);
  };
  return { ...s, client, call, press, close: () => Promise.all([client.close(), s.server.close()]) };
}

const formOf = (body: { forms: FormModel[] }, goalId: string) => body.forms.find((f) => f.goalId === goalId)!;

test("form tools need a read-and-write token", async () => {
  const names = async (scopes: McpPrincipal["scopes"]) => {
    const c = await connect({ scopes });
    const out = (await c.client.listTools()).tools.map((t) => t.name).filter((n) => n.startsWith("open_") || n === "star_evidence");
    await c.close();
    return out.sort();
  };
  assert.deepEqual(await names(["goals:read"]), []);
  assert.deepEqual(await names(["goals:read", "goals:write"]), ["open_check_in", "open_evidence_picker", "open_goal_form", "open_process", "open_tracker_setup", "star_evidence"]);
});

test("open_check_in gathers what needs logging, worst first, with missed periods", async () => {
  const c = await connect({ work: { ...NO_WORK, labels: ["ai", "infra"] } });
  const { body } = await c.call("open_check_in");
  assert.deepEqual(body.forms.map((f: FormModel) => [f.goalId, f.kind]), [["plan", "log"], ["count", "log"], ["ctx", "context"]]);
  const plan = formOf(body, "plan");
  assert.equal(plan.actions[0]!.args.period, 1);
  assert.deepEqual(plan.periods!.map((p) => [p.label, p.state, p.selected]), [["Jan", "owed", true], ["Feb", "current", false]]);
  assert.deepEqual(body.noTracker, [{ goalId: "bare", goal: "New thing" }]);
  assert.deepEqual(body.cantLog.map((x: { goalId: string }) => x.goalId), ["ctx"]);
  assert.deepEqual(formOf(body, "ctx").fields[0]!.options!.map((o) => o.value), ["ai", "infra"]);
  const all = await c.call("open_check_in", { include_on_pace: true });
  assert.ok(formOf(all.body, "list"));
  assert.equal((await c.call("open_check_in", { limit: 1 })).body.more, 2);
  await c.close();
});

test("a counter logs with one tap, and a note or date only when changed", async () => {
  const c = await connect();
  const form = (await c.call("open_check_in", { goal_id: "count" })).body.forms[0] as FormModel;
  assert.equal((await c.press(form, {})).isError, false);
  assert.equal(c.readings[0]!.value, 1);
  assert.equal(c.readings[0]!.note, null);
  assert.equal(c.readings[0]!.ts.getTime(), NOW.getTime());
  await c.press(form, { value: 3, note: "Pairing", date: "2027-02-10" });
  assert.equal(c.readings[1]!.value, 3);
  assert.equal(c.readings[1]!.ts.toISOString().slice(0, 10), "2027-02-10");
  await c.close();
});

test("a plan period saves what changed, and clears an emptied value", async () => {
  const entries = [{ id: "x", ts: Date.parse("2027-02-02"), value: { periodKey: "2027-02", values: { lvl: "Low", prs: 4 } }, note: null, source: "manual" }];
  const c = await connect({ entries: { plan: entries } });
  const form = (await c.call("open_check_in", { goal_id: "plan" })).body.forms[0] as FormModel;
  assert.equal(form.actions[0]!.label, "Update");
  assert.equal(form.fields.find((f) => f.label === "PRs")!.readOnly, true);
  await c.press(form, { "values.talk": true, "values.lvl": null, "values.prs": 9, "evidence.talk": "PR !12" });
  assert.deepEqual(c.readings[0]!.value, { periodKey: "2027-02", values: { talk: true, prs: 4 }, evidence: { talk: "PR !12" } });
  await c.close();
});

test("a checklist sends only the items that were ticked or unticked", async () => {
  const saved = [{ id: "x", ts: 1, value: { items: [{ id: "a", label: "AWS", done: true }, { id: "b", label: "GCP", done: false }] }, note: null, source: "manual" }];
  const c = await connect({ entries: { list: saved } });
  const form = (await c.call("open_check_in", { goal_id: "list" })).body.forms[0] as FormModel;
  assert.equal(form.subtitle, "1 of 2 done");
  assert.deepEqual(buildArgs(form, form.actions[0]!, { check: ["b"], add: ["CKA"] }).args, { goal_id: "list", check: ["b"], uncheck: ["a"], add: ["CKA"] });
  await c.press(form, { check: ["a", "b"] });
  assert.deepEqual((c.readings[0]!.value as { items: Array<{ done: boolean }> }).items.map((i) => i.done), [true, true]);
  await c.close();
});

test("setup questions are picked from the user's own labels", async () => {
  const c = await connect({ work: { ...NO_WORK, labels: ["ai"] } });
  const form = formOf((await c.call("open_check_in")).body, "ctx");
  await c.press(form, { "answers.labels": ["ai"] });
  assert.deepEqual(c.contexts, [{ id: "ctx", answers: { labels: ["ai"] } }]);
  await c.close();
});

test("every reading shape builds a value its tool accepts", async () => {
  const cases: Array<[string, Record<string, unknown>, unknown]> = [
    ["SCALE", { value: 4 }, 4],
    ["FREE_TEXT", { value: "Shipped" }, "Shipped"],
    ["BEFORE_AFTER", { "value.baseline": 9, "value.current": 0 }, { baseline: 9, current: 0 }],
    ["DATE_LOG", {}, "2027-02-15T00:00:00.000Z"],
    ["INCIDENT_LOG", { "value.severity": "P2", "value.downtime": 12, "value.preventive": "open" }, { severity: "P2", downtime: 12, preventive: "open" }],
  ];
  const before = SPECS.count!;
  try {
    for (const [widget, input, stored] of cases) {
      SPECS.count = { widget };
      const c = await connect();
      const form = (await c.call("open_check_in", { goal_id: "count" })).body.forms[0] as FormModel;
      assert.equal((await c.press(form, input)).isError, false, widget);
      assert.deepEqual(c.readings[0]!.value, stored, widget);
      await c.close();
    }
  } finally {
    SPECS.count = before;
  }
});

test("a form names its empty required fields instead of sending", () => {
  const form = logForm({ goal: G, spec: { widget: "SCALE" }, entries: [], answers: {}, now: NOW.getTime() });
  assert.deepEqual(buildArgs(form, form.actions[0]!, {}).missing, ["value"]);
  const setupForm = trackerSetupForm(G, null);
  assert.deepEqual(buildArgs(setupForm, setupForm.actions[0]!, {}), { args: { goal_id: "g", mode: "analyze" }, missing: [] });
  assert.deepEqual(buildArgs(setupForm, setupForm.actions[1]!, {}).missing, ["description"]);
});

test("a tracker that can't be logged says why", () => {
  const log = (spec: Record<string, unknown> | null) => logForm({ goal: G, spec, entries: [], answers: {}, now: NOW.getTime() });
  assert.match(log(null).message!, /no tracker/);
  assert.match(log({ ...SPECS.plan, approval: { status: "pending" } }).message!, /waiting for approval/);
  assert.match(log(SPECS.ctx!).message!, /automatically/);
  assert.equal(contextForm(G, SPECS.count!, {}, NO_WORK), null);
});

test("open_goal_form adds and edits with only the changed fields", async () => {
  const c = await connect();
  const add = (await c.call("open_goal_form", { parent_id: "o1", prefill: { title: "Docs" } })).body.forms[0] as FormModel;
  assert.equal(add.fields.find((f) => f.label === "Weight")!.value, 10);
  await c.press(add, { priority: "high" });
  const made = c.tree()[0]!.l2s.at(-1)!;
  assert.deepEqual([made.title, made.weightage, made.priority], ["Docs", 10, "high"]);

  const edit = (await c.call("open_goal_form", { goal_id: "count" })).body.forms[0] as FormModel;
  assert.deepEqual(buildArgs(edit, edit.actions[0]!, { weightage: 25 }).args, { goal_id: "count", weightage: 25 });
  await c.press(edit, { weightage: 25 });
  assert.equal(c.tree()[0]!.l2s[0]!.weightage, 25);
  const high = goalForm(c.tree(), { goalId: made.id });
  assert.deepEqual(buildArgs(high, high.actions[0]!, { priority: "" }).args, { goal_id: made.id, priority: "" });
  assert.match((await c.call("open_goal_form", { goal_id: "nope" })).body, /No goal with that id/);
  assert.match((await c.call("open_goal_form", { goal_id: "asg_1" })).body, /set by your manager/);
  await c.close();
});

test("goalForm starts with an objective when there are none", () => {
  const f = goalForm([], {});
  assert.equal(f.title, "New objective");
  assert.match(f.message!, /start with one/);
  assert.ok(!f.fields.some((x) => x.path[0] === "parent_id" || x.path[0] === "due_date"));
});

test("a development plan's setup form asks for the document only", () => {
  const goal = { id: "p", title: "Complete my Personalized Development Plan" };
  const f = trackerSetupForm(goal, null);
  assert.deepEqual(f.fields.map((x) => x.control), ["document"]);
  assert.deepEqual(buildArgs(f, f.actions[0]!, {}).missing, ["document_text"]);
  assert.deepEqual(buildArgs(f, f.actions[0]!, { document_text: "Jan: Rust" }).args, { goal_id: "p", mode: "describe", document_text: "Jan: Rust" });
  const blocked = trackerSetupForm(goal, null, false);
  assert.deepEqual(blocked.fields.map((x) => x.control), ["textarea"]);
  assert.equal(blocked.actions[0]!.label, "Suggest a tracker");
});

test("open_tracker_setup lists the goals with no tracker", async () => {
  const c = await connect();
  const { body } = await c.call("open_tracker_setup");
  assert.deepEqual(body.forms.map((f: FormModel) => f.goalId), ["bare"]);
  const one = (await c.call("open_tracker_setup", { goal_id: "count" })).body.forms[0] as FormModel;
  assert.match(one.message!, /replaces the current one/);
  await c.close();
});

const ghPr = (id: number, number: number, extra = {}) => ({
  id, number, title: `PR ${number}`, html_url: `https://github.com/acme/app/pull/${number}`,
  repository_url: "https://api.github.com/repos/Acme/App", pull_request: { merged_at: "2027-02-10T00:00:00Z" }, labels: [{ name: "AI" }], ...extra,
});

test("the evidence picker marks starred work and saves picks under the website's ids", async () => {
  const items = fromGithubSearch({ items: [ghPr(1, 11), ghPr(2, 12)] });
  const c = await connect({ work: { ...NO_WORK, items, connected: ["GitHub"] } });
  const { body } = await c.call("open_evidence_picker");
  assert.deepEqual(body.items.map((i: { id: string; starred: boolean; impact: string }) => [i.id, i.starred, i.impact]), [["mr-gh-1", true, "Faster builds"], ["mr-gh-2", false, ""]]);
  assert.equal(body.problem, null);
  const pick = body.items[1];
  const saved = await c.call("star_evidence", { items: [{ id: pick.id, ref: pick.ref, title: pick.title, date: pick.mergedAt, impact: "Cut costs" }] });
  assert.equal(saved.body.added, 1);
  assert.deepEqual(c.evidence[0], { id: "mr-gh-2", kind: "merged-pr", ref: "!12", title: "PR 12", date: "2027-02-10", impact: "Cut costs" });
  assert.equal((await c.call("star_evidence", { items: [{ id: "ticket-1", ref: "x", title: "x" }] })).isError, true);
  await c.close();
  const none = await connect();
  assert.match((await none.call("open_evidence_picker")).body.problem, /aren't connected/);
  await none.close();
});

test("provider rows become evidence items", () => {
  assert.deepEqual(fromGithubSearch({ items: [ghPr(7, 3), { id: 8, number: 4 }] }).map((i) => [i.id, i.ref, i.repo, i.labels]), [["mr-gh-7", "!3", "acme/app", ["ai"]]]);
  const gl = fromGitlabList([{ id: 5, iid: 2, title: "MR", merged_at: "2027-02-01T00:00:00Z", web_url: "javascript:x", references: { full: "Team/Api!2" }, labels: ["Bug"] }]);
  assert.deepEqual(gl.map((i) => [i.id, i.ref, i.repo, i.url, i.labels]), [["mr-5", "!2", "team/api", null, ["bug"]]]);
  assert.deepEqual(fromGithubSearch(null), []);
});

test("loadRecentWork skips what isn't connected and names what failed, without leaking the token", async () => {
  const who = { orgId: new ObjectId(), userId: new ObjectId() };
  const loadTokens = (async ({ providerId }: { providerId: string }) =>
    providerId === "github" ? { accessToken: "secret-token" } : null) as never;
  const urls: string[] = [];
  const ok = await loadRecentWork(who, new Date("2027-01-15T00:00:00Z"), {
    loadTokens,
    fetchImpl: (async (url: string) => { urls.push(url); return new Response(JSON.stringify({ items: [ghPr(1, 1)] })); }) as never,
  });
  assert.equal(urls.length, 1);
  assert.match(decodeURIComponent(urls[0]!), /author:@me merged:>=2027-01-15/);
  assert.deepEqual([ok.items.length, ok.repos, ok.labels, ok.connected], [1, ["acme/app"], ["ai"], ["GitHub"]]);
  const down = await loadRecentWork(who, NOW, { loadTokens, fetchImpl: (async () => new Response("secret-token", { status: 500 })) as never });
  assert.deepEqual([down.items, down.unavailable], [[], ["GitHub"]]);
  assert.ok(!JSON.stringify(down).includes("secret-token"));
});

test("a new goal's weight counts the whole plan when that is how goals are weighed", () => {
  const weight = (l1s: GoalL1[], parentId?: string) => goalForm(l1s, { parentId }).fields.find((f) => f.label === "Weight")!;
  const o = tree()[0]!;
  const plan = [{ ...o, id: "o1", l2s: [l2("a", "A", 60)] }, { ...o, id: "o2", l2s: [l2("b", "B", 40)] }];
  assert.deepEqual([weight(plan, "o1").value, weight(plan, "o1").help], [0, "The plan's other goals add up to 100%."]);
  const each = [{ ...o, id: "o1", l2s: [l2("a", "A", 60)] }, { ...o, id: "o2", l2s: [l2("b", "B", 100)] }];
  assert.deepEqual([weight(each, "o1").value, weight(each, "o1").help], [40, "The others here add up to 60%."]);
});

test("a log form for a past period is dated in that period, and sends the date", () => {
  const at = (day?: string) => logForm({ goal: G, spec: SPECS.count!, entries: [], answers: {}, now: NOW.getTime(), day });
  const past = at("2027-01-16");
  const field = past.fields.find((f) => f.path[0] === "date")!;
  assert.equal(field.value, "2027-01-16");
  assert.notEqual(field.more, true); // in sight, so it's clear which period is being filled
  // Left alone, it still has to be sent, or the entry would land on today.
  assert.equal((buildArgs(past, past.actions[0]!, { value: 1 }) as { date?: string }).date, "2027-01-16");

  const today = at().fields.find((f) => f.path[0] === "date")!;
  assert.deepEqual([today.value, today.more], ["2027-02-15", true]);
});

test("open_check_in takes the day a reading is for, but never a future one", async () => {
  const c = await connect();
  const open = (date: string) => c.call("open_check_in", { goal_id: "count", date });
  const { body } = await open("2027-01-16");
  assert.equal(formOf(body, "count").fields.find((f) => f.path[0] === "date")!.value, "2027-01-16");
  const future = await open("2027-03-01");
  assert.equal(future.isError, true);
  assert.equal(future.body, "A reading can't be for a future date.");
  await c.close();
});
