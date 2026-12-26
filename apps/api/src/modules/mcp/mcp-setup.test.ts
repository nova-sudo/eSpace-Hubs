/**
 * The ways someone gives a goal what it is missing: its settings, a pasted
 * link, a scorecard's hand-logged part, a claim, or another judge. Pure rules
 * first, then the tools through a real client with the stores stubbed.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { GoalL1, McpScope, User } from "../../db/types.js";
import { changeOf } from "../agent/changes.js";
import { periodGrid } from "./entries.js";
import { logForms } from "./forms.js";
import type { McpData, RawEntry } from "./data.js";
import { placesFor, readLink } from "./links.js";
import { loggingGuide } from "./logging.js";
import type { McpManagerActions } from "./manager-actions.js";
import { mergeLevels } from "./manager-policy-tools.js";
import { logTarget } from "./parts.js";
import { rehearse } from "./rehearse.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";
import { changeSettings, settingsOf } from "./tracker-settings.js";
import type { McpWrites } from "./writes.js";

const NOW = new Date("2026-12-26T10:00:00Z");
const RUNBOOK = "https://github.com/acme/api/blob/main/RUNBOOK.md";
const FIX = "https://github.com/acme/api/pull/12";
const TIERS = { notAchieved: "a", achieved: "b", overAchieved: "c", roleModel: "d" };
const base = { reasoning: "Because.", tiers: TIERS };

const RESTORE = {
  ...base, title: "Restore dev environments", kind: "auto", widget: "RESTORE_TIME", approval: { status: "approved" }, tiersLocked: true,
  source: {
    provider: "combined", metric: "restore_time", window: "90d", target: { op: "<=", value: 120 },
    environments: [{ provider: "github", repo: "acme/api", environment: "Production" }],
  },
};
const LABELS = { ...base, title: "Tested PRs", kind: "auto", widget: "LABEL_SHARE", source: { provider: "combined", metric: "label_share", window: "quarter", labels: ["tests"], target: { op: ">=", value: 50 } } };
const DEFECTS = { ...base, title: "Defects", kind: "auto", widget: "DEFECT_RATE", source: { provider: "combined", metric: "defect_rate", window: "quarter", target: { op: "<=", value: 5 } } };
const SCORECARD = {
  ...base, title: "Delivery", kind: "hybrid", widget: "SCORECARD",
  scorecard: {
    components: [
      { widget: "DEFECT_RATE", kind: "auto", weight: 60, label: "Defects", source: DEFECTS.source },
      { widget: "COUNTER", kind: "manual", weight: 40, label: "Demos", manual: { prompt: "Demos given", unit: "demos", cadence: "monthly", target: { op: ">=", value: 3 } } },
    ],
  },
};
const COUNTER = { ...base, title: "Talks", kind: "manual", widget: "COUNTER", manual: { prompt: "Talks", unit: "talks", cadence: "weekly", target: { op: ">=", value: 4 } } };
const SPECS: Record<string, Record<string, unknown>> = { restore: RESTORE, labels: LABELS, defects: DEFECTS, score: SCORECARD, talks: COUNTER, asg_1: DEFECTS };

const text = (f: () => unknown) => {
  try { f(); } catch (e) { return (e as Error).message; }
  return "";
};

// ─── rules ───────────────────────────────────────────────────────────

test("an automatic goal names what its setup is missing instead of 'nothing to log'", () => {
  const g = loggingGuide(RESTORE);
  assert.equal(g.loggable, false);
  assert.match(g.reason!, /isn't finished\. Add the runbook link for/);
  assert.deepEqual(g.needs.map((n) => n.fixWith), ["update_tracker_settings"]);
  assert.match(loggingGuide(LABELS).reason!, /Nothing to log/);
  assert.deepEqual(g.claims.parts.map((p) => p.id), ["on_call_cover"]);
});

test("a scorecard says which part is logged by hand, and logs under that part", () => {
  const g = loggingGuide(SCORECARD);
  assert.equal(g.logWith, "record_reading, with part");
  assert.deepEqual(g.parts.map((p) => [p.part, p.label, p.unit]), [[2, "Demos", "demos"]]);
  assert.equal(logTarget(SCORECARD, "score").goalId, "score::sc1");
  assert.equal(logTarget(SCORECARD, "score", "demos").goalId, "score::sc1");
  assert.match(text(() => logTarget(SCORECARD, "score", 1)), /2 \(Demos\)/);
  assert.match(text(() => logTarget(COUNTER, "talks", 1)), /no parts/);
  const [form, ...rest] = logForms({ goal: { id: "score", title: "Delivery" }, spec: SCORECARD, entries: [], answers: {}, now: NOW.getTime() });
  assert.equal(rest.length, 0);
  assert.equal(form!.actions[0]!.args.part, 2);
});

test("settings change one thing, keep the rest, and say before and after", () => {
  const name = settingsOf(RESTORE)![0]!.environments![0]!.name;
  const { spec, changed } = changeSettings("restore", RESTORE, { runbooks: { [name]: RUNBOOK } });
  assert.deepEqual(changed, [{ what: `Runbook for ${name}`, was: "none", now: RUNBOOK }]);
  assert.equal((spec.source as typeof RESTORE.source & { environments: Array<{ runbook?: string }> }).environments[0]!.runbook, RUNBOOK);
  assert.deepEqual([spec.approval, spec.tiersLocked], [RESTORE.approval, true]);
  assert.deepEqual(changeSettings("labels", LABELS, { target: 70 }).changed, [{ what: "Target", was: ">= 50", now: ">= 70" }]);
  assert.deepEqual(changeSettings("labels", LABELS, { repo: "Acme/API" }).changed, [{ what: "Repo", was: "all repos", now: "acme/api" }]);
  assert.equal((RESTORE.source.environments[0] as { runbook?: string }).runbook, undefined);
});

test("settings refuse what doesn't fit, with the reason", () => {
  const why = (id: string, change: object) => text(() => changeSettings(id, SPECS[id]!, change));
  assert.match(why("restore", { runbooks: { Production: "https://wiki.test/runbook" } }), /No environment called|file on GitHub/);
  assert.match(why("restore", { runbooks: { Nope: RUNBOOK } }), /No environment called "Nope"/);
  assert.match(why("labels", { target: 50 }), /already/);
  assert.match(why("labels", {}), /Say what to change/);
  assert.match(why("labels", { labels: [] }), /at least one/);
  assert.match(why("labels", { job: "deploy" }), /Jenkins/);
  assert.match(why("score", { target: 4 }), /which part/);
  assert.match(why("score", { weights: { Demos: 50 } }), /add up to 100/);
  assert.match(text(() => changeSettings("p", { widget: "COMPOSED" }, { target: 1 })), /manager approves/);
});

test("a scorecard's weights and one part's target change together", () => {
  const { spec, changed } = changeSettings("score", SCORECARD, { part: "Demos", target: 5, weights: { 1: 50, Demos: 50 } });
  assert.deepEqual(changed.map((c) => c.what), ["Demos: Target", "Defects: Weight", "Demos: Weight"]);
  assert.deepEqual((spec.scorecard as typeof SCORECARD.scorecard).components.map((c) => c.weight), [50, 50]);
});

test("a link is read by its address", () => {
  const kind = (u: string) => readLink(u).kind;
  assert.equal(kind(RUNBOOK), "file");
  assert.deepEqual([kind(`${FIX}/files`), readLink(FIX).ref], ["pull_request", "!12"]);
  assert.equal(kind("https://git.test/team/app/-/merge_requests/4"), "pull_request");
  assert.equal(kind("https://jira.test/browse/ABC-9"), "ticket");
  assert.equal(kind("https://github.com/acme/api"), "repo");
  assert.equal(kind("https://github.com/acme/api/actions/workflows/deploy.yml"), "workflow");
  assert.equal(kind("https://ci.test/job/api/job/main/"), "jenkins_job");
  assert.equal(kind("https://docs.test/rota"), "page");
  assert.match(text(() => readLink("rota")), /full web address/);
});

test("a runbook link goes first to the environment that has none, with arguments that save", () => {
  const goals = Object.entries(SPECS).map(([id, spec]) => ({ id, title: id, spec }));
  const [first] = placesFor(readLink(RUNBOOK), goals);
  assert.deepEqual([first!.goalId, first!.tool, first!.missing], ["restore", "update_tracker_settings", true]);
  const { goal_id, ...change } = first!.args;
  assert.equal(changeSettings(String(goal_id), RESTORE, change).changed.length, 1);
  assert.ok(placesFor(readLink(FIX), goals).some((p) => p.tool === "add_claim" && p.args.kind === "defect"));
  assert.ok(placesFor(readLink(RUNBOOK), goals).every((p) => p.goalId !== "asg_1" || p.tool !== "update_tracker_settings"));
});

test("a goal logged by week has weeks to attach a file to", () => {
  const grid = periodGrid(COUNTER, [], NOW.getTime());
  assert.equal(grid.periodic, true);
  assert.ok(grid.windows.length > 10);
  assert.equal(periodGrid({ widget: "MILESTONE" }, [], NOW.getTime()).periodic, false);
});

test("a policy edit replaces only the levels it names", () => {
  assert.deepEqual(mergeLevels(TIERS, { achieved: "six" }), { ...TIERS, achieved: "six" });
  assert.equal(mergeLevels(TIERS, undefined), undefined);
  assert.equal(mergeLevels({ ...TIERS, notAchieved: null, overAchieved: null, roleModel: null }, { achieved: null }), null);
});

// ─── tools ───────────────────────────────────────────────────────────

async function connect({ scopes = ["goals:read", "goals:write", "team:read", "team:write"], role = "manager" }: { scopes?: McpScope[]; role?: string } = {}) {
  const calls: Array<[string, unknown]> = [];
  const goal = (id: string) => ({ id, title: String(SPECS[id]!.title), description: "", weightage: 20, dueDate: "2026-12-31" });
  const own = Object.keys(SPECS).filter((id) => id !== "asg_1").map(goal);
  const claims = [
    { id: "c1", goalId: "defects", kind: "defect", subject: FIX, subjectLabel: "Fix login", text: "Not mine", url: null, period: "2026-Q4", status: "pending", decision: null, createdAt: NOW.toISOString() },
    { id: "c2", goalId: "restore", kind: "part", subject: "on_call_cover", subjectLabel: "On-call cover", text: "Nights", url: null, period: "2026-Q4", status: "confirmed", decision: null, createdAt: NOW.toISOString() },
  ];
  const entries: RawEntry[] = [{ id: "e1", goalId: "score::sc1", ts: Date.parse("2026-12-02T12:00:00Z"), value: 1, note: null, source: "mcp" } as RawEntry];
  const data = {
    goalTree: async () => ({ l1s: [{ id: "o1", title: "Grow", l2s: own }] as unknown as GoalL1[], assigned: [{ id: "asg__root", title: "Shared", l2s: [goal("asg_1")] }], updatedAt: null }),
    goalSpec: async (_p: unknown, id: string) => SPECS[id] ?? null,
    goalInputs: async (_p: unknown, id: string) => (id === "score" ? entries : []),
    goalContextAnswers: async () => ({}),
    claims: async (_p: unknown, id?: string) => claims.filter((c) => !id || c.goalId === id),
    team: {},
  } as unknown as McpData;
  const writes = {
    async updateTracker(_p: unknown, goalId: string, spec: unknown) { calls.push(["tracker", { goalId, spec }]); },
    async appendReading(_p: unknown, input: { goalId: string }) { calls.push(["reading", input.goalId]); return { id: "r1" }; },
    async deleteEntry(_p: unknown, goalId: string, id: string) { calls.push(["delete", [goalId, id]]); return true; },
    async addClaim(_p: unknown, input: { goalId: string; kind: string }) {
      calls.push(["claim", input]);
      return { claim: { ...claims[0], id: "c3", subjectLabel: "On-call cover" }, goal: "x", sentTo: null };
    },
    async withdrawClaim(_p: unknown, id: string) { calls.push(["withdraw", id]); return claims[0]; },
  } as unknown as McpWrites;
  const policy = { code: "ENG-1", cycleKey: "2026", finalTiers: TIERS, cadenceTiers: null, updatedAt: "a" };
  const manager = {
    claims: async () => [{ ...claims[0], user: { id: "u1", displayName: "Sam" }, goal: { id: "defects", title: "Defects" }, createdAt: "2026-12-23T10:00:00Z" }],
    async decideClaim(_p: unknown, userId: string, id: string, input: object) {
      calls.push(["decide", { userId, id, ...input }]);
      return { claim: { ...claims[0], status: "confirmed" }, goal: "Defects", report: "Sam" };
    },
    policies: async () => ({ policies: [policy], codes: [{ code: "ENG-1", level: "l2", title: "Quality", goals: 4, people: 3 }] }),
    async setPolicy(_p: unknown, code: string, year: string, tiers: object) { calls.push(["policy", { code, year, ...tiers }]); return { ...policy, ...tiers }; },
    async removePolicy(_p: unknown, code: string, year: string | null) { calls.push(["remove", { code, year }]); return true; },
  } as unknown as McpManagerActions;
  const principal: McpPrincipal = {
    userId: new ObjectId(), orgId: new ObjectId(), tokenId: new ObjectId(), user: { status: "active", role, roles: [role] } as unknown as User, scopes,
  };
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, { audit: async () => {}, writes, manager, now: () => NOW });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    const t = r.content[0]!.text;
    return { error: r.isError ? t : null, body: (r.isError ? {} : JSON.parse(t)) as Record<string, any> };
  };
  return {
    call, calls,
    names: (await client.listTools()).tools.map((t) => t.name),
    refused: (name: string, args: Record<string, unknown>) => rehearse({ principal, data, writes, manager, now: () => NOW }, name, args),
    change: (name: string, args: Record<string, unknown>) => changeOf(data, principal, name, args, NOW, manager),
  };
}

test("a read-only connection sees claims but changes nothing", async () => {
  const { names } = await connect({ scopes: ["goals:read", "team:read"] });
  for (const n of ["list_claims", "list_claims_to_confirm", "list_tier_policies"]) assert.ok(names.includes(n), n);
  for (const n of ["update_tracker_settings", "hand_over_goal", "add_claim", "withdraw_claim", "decide_claim", "set_tier_policy", "remove_tier_policy"]) assert.ok(!names.includes(n), n);
  const dev = await connect({ role: "dev" });
  for (const n of ["list_claims_to_confirm", "decide_claim", "list_tier_policies", "set_tier_policy"]) assert.ok(!dev.names.includes(n), n);
});

test("place_link then update_tracker_settings saves a runbook", async () => {
  const { call, calls, change } = await connect();
  const { body } = await call("place_link", { url: RUNBOOK });
  const place = body.places[0];
  assert.equal(place.goal, "Restore dev environments");
  assert.match((await change(place.tool, place.args))!.effect!, /none to https:\/\/github\.com/);
  const saved = await call(place.tool, place.args);
  assert.deepEqual(saved.body.stillNeeds, []);
  assert.equal(calls[0]![0], "tracker");
  assert.ok((await call("update_tracker_settings", { goal_id: "asg_1", target: 3 })).error);
  assert.equal(calls.length, 1);
});

test("a scorecard's part is logged and deleted under its own id", async () => {
  const { call, calls, change } = await connect();
  assert.equal((await call("record_reading", { goal_id: "score", part: 2, value: 1 })).body.part, "Demos");
  assert.match((await change("record_reading", { goal_id: "score", part: "Demos", value: 1 }))!.effect!, /1 to 2 demos/);
  await call("delete_entry", { goal_id: "score", entry_id: "e1" });
  assert.deepEqual(calls, [["reading", "score::sc1"], ["delete", ["score::sc1", "e1"]]]);
  assert.match((await call("record_reading", { goal_id: "restore", value: 1 })).error!, /runbook/);
});

test("a claim is checked before it is sent, says who gets it, and can be taken back until confirmed", async () => {
  const { call, calls, refused } = await connect();
  const { body } = await call("add_claim", { goal_id: "restore", kind: "part", subject: "on_call_cover", text: "Nights" });
  assert.equal(body.sentTo, null);
  assert.match(body.note, /No manager/);
  assert.match((await refused("add_claim", { goal_id: "talks", kind: "explanation", text: "x" }))!, /note to its entries/);
  assert.equal((await call("list_claims", { goal_id: "defects" })).body.claims[0].goal, "Defects");
  assert.match((await call("withdraw_claim", { claim_id: "c2" })).error!, /stays/);
  assert.equal((await call("withdraw_claim", { claim_id: "c1" })).body.withdrawn, true);
  assert.deepEqual(calls.map(([n]) => n), ["claim", "withdraw"]);
});

test("handing a goal over keeps its tracker, and taking it back needs it handed over", async () => {
  const { call, calls } = await connect();
  assert.equal((await call("hand_over_goal", { goal_id: "talks", to: "manager", why: "They see the talks" })).body.judgedBy, "manager");
  const { spec } = calls[0]![1] as { spec: Record<string, unknown> };
  assert.deepEqual(spec.delegated, { delegated: true, judge: "manager", note: "They see the talks" });
  assert.deepEqual(spec.manual, COUNTER.manual);
  assert.match((await call("hand_over_goal", { goal_id: "talks", to: "me" })).error!, /nothing to take back/);
});

test("a manager answers claims and writes levels for a code", async () => {
  const { call, calls, change, refused } = await connect();
  const { body } = await call("list_claims_to_confirm");
  assert.deepEqual([body.count, body.claims[0].fix, body.claims[0].waitingDays], [1, FIX, 3]);
  assert.equal((await call("decide_claim", { user_id: "u1", claim_id: "c1", decision: "confirm" })).body.status, "confirmed");
  const edit = { code: "eng-1", levels: { achieved: "Under 5%" } };
  assert.match((await change("set_tier_policy", edit))!.effect!, /4 goals of 3 people.*\nAchieved was: b/);
  assert.equal(await refused("set_tier_policy", edit), null);
  await call("set_tier_policy", edit);
  assert.deepEqual(calls.at(-1), ["policy", { code: "ENG-1", year: "2026", finalTiers: { ...TIERS, achieved: "Under 5%" }, cadenceTiers: undefined }]);
  assert.match((await call("set_tier_policy", { ...edit, code: "X" })).error!, /No goal has the code/);
  assert.equal((await call("remove_tier_policy", { code: "ENG-1" })).body.removed, true);
});
