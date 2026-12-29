/**
 * Questions a tester really asked, replayed against the real tools with a
 * made-up person and a scripted model. The model's choices are given; what is
 * tested is everything around them: which calls run, what gets saved, what
 * the person is asked, and what they end up seeing.
 */

import assert from "node:assert/strict";
import test from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { ObjectId } from "mongodb";
import type { GoalL1, GoalL2, User } from "../../db/types.js";
import type { GuidedView, McpData, RawEntry } from "../mcp/data.js";
import type { McpManagerActions } from "../mcp/manager-actions.js";
import { rehearse } from "../mcp/rehearse.js";
import { createMcpServer } from "../mcp/server.js";
import type { McpPrincipal } from "../mcp/tokens.js";
import type { McpWrites } from "../mcp/writes.js";
import { appTools } from "./app-tools.js";
import type { AgentEvent } from "./events.js";
import { runInputSchema, type RunInput } from "./input.js";
import { personData } from "./person-data.js";
import { contextNote } from "./prompt.js";
import { runAgent, type ModelTurn } from "./run.js";
import { openToolBox } from "./tools.js";

const NOW = new Date("2026-12-25T10:00:00Z");
const day = (d: string) => new Date(`${d}T12:00:00Z`).getTime();

const l2 = (id: string, title: string): GoalL2 =>
  ({ id, code: id, title, category: "MBO", weightage: 20, startDate: "2026-01-01", dueDate: "2026-12-31" }) as unknown as GoalL2;
const GOALS = [
  l2("quality", "Self-rated code review quality"),
  l2("sharing", "Deliver 6 knowledge-sharing sessions"),
  l2("ci", "Keep CI build pass rate at 90%+"),
  l2("restore", "Restore environments within 2 hours of an incident"),
  l2("journal", "Weekly learning journal"),
];
const SPECS: Record<string, Record<string, unknown>> = {
  quality: { widget: "SCALE", variant: "manual", cadence: "monthly" },
  sharing: { widget: "COUNTER", variant: "manual", cadence: "monthly", manual: { unit: "sessions", target: { op: ">=", value: 6 } } },
  ci: { widget: "BUILD_PASS_RATE", variant: "auto", source: { provider: "github" } },
  restore: { widget: "INCIDENT_LOG", variant: "manual", manual: { target: { op: "<=", value: 120, unit: "minutes" } } },
  journal: { widget: "FREE_TEXT", variant: "manual", cadence: "weekly" },
};
const plan = (): NonNullable<GuidedView["plan"]> =>
  ({
    status: "active",
    updatedAt: NOW,
    goals: [
      { goalId: "ci", tier: "achieved", actions: [{ id: "act-flaky", title: "Quarantine the flaky login tests", due: "2026-12-18", doneAt: null }] },
      { goalId: "restore", tier: "achieved", actions: [
        { id: "act-runbook", title: "Write the restore runbook", due: "2026-12-27", doneAt: null },
        { id: "act-drill", title: "Run a drill", due: null, doneAt: new Date("2026-12-10") },
      ] },
    ],
  }) as unknown as NonNullable<GuidedView["plan"]>;

type Call = { tool: string; args: Record<string, unknown> };
/** One answer of the model: words, calls, or both. */
type Step = string | Call | Array<string | Call>;
const call = (tool: string, args: Record<string, unknown> = {}): Call => ({ tool, args });

function person({ breaks = null as string | null, guided = { plan: plan() } as GuidedView } = {}) {
  const saved: Array<Record<string, unknown>> = [];
  const ticked: string[] = [];
  const entries: Record<string, RawEntry[]> = {
    sharing: [["2026-10-06", 1], ["2026-11-05", 1], ["2026-12-03", 2]].map(([d, value], i) => ({ id: `e${i}`, ts: day(d as string), value, note: null, source: "manual" })),
    restore: [{ id: "down", ts: day("2026-12-10"), value: { severity: "P1", downtime: 100 }, note: null, source: "manual" }],
  };
  const row = (id: string, status: string, over: object = {}) => ({
    id, code: id, title: GOALS.find((g) => g.id === id)!.title, dueDate: "2026-12-31", status, statusReason: null, entryCount: 3,
    variant: SPECS[id]!.variant, tier: null, lastActivityAt: null, periods: null, source: null, reading: null, readingAsOf: null, ...over,
  });
  const l1 = { id: "o1", code: "o1", title: "Grow", category: "MBO", weightage: 100, l2s: GOALS } as unknown as GoalL1;
  const data = {
    goalTree: async () => ({ l1s: [l1], assigned: [], updatedAt: null }),
    goalHealth: async () => ({
      summary: { total: 5, graded: 0, byStatus: {}, byTier: {}, worst: null, lastEntryAt: null, openDisputes: 0 },
      groups: [{ l1, goals: [
        row("quality", "on-pace", { periods: [{ key: "2026-12", label: "Dec", start: "2026-12-01", end: "2026-12-31", state: "filled" }] }),
        row("sharing", "behind", { statusReason: "Nothing logged for Nov." }),
        row("ci", "auto", { source: { widget: "BUILD_PASS_RATE", labelMode: null } }),
        row("restore", "on-pace"),
        row("journal", "on-pace"),
      ] }],
    }),
    goalDetail: async (_p: unknown, id: string) => {
      const g = GOALS.find((x) => x.id === id)!;
      return { goal: { ...g }, l1: null, spec: { widget: SPECS[id]!.widget, target: (SPECS[id]!.manual as { target?: unknown } | undefined)?.target ?? null, tiers: [], source: null }, ai: null, manager: null, entries: [], evidence: [], entryCount: 0, windows: null, rubric: null };
    },
    goalSpec: async (_p: unknown, id: string) => SPECS[id] ?? null,
    goalInputs: async (_p: unknown, id: string) => entries[id] ?? [],
    goalFiles: async () => [],
    goalContextAnswers: async () => ({}),
    listEvidence: async () => [],
    listSnapshots: async () =>
      [["W51-2026", 90], ["W48-2026", 84], ["W47-2026", 81], ["W46-2026", 93]].map(([week, value]) => ({
        week, capturedAt: "", capturedBy: "visit", partial: false, metrics: {}, note: "", goalReadings: { ci: { cumulative: value } },
      })),
    countUnreadNotifications: async () => 0,
    integrations: async () => [],
    guided: async () => guided,
  } as unknown as McpData;
  const writes = {
    appendReading: async (_p, input) => {
      if (breaks) throw new Error(breaks);
      saved.push({ ...input });
      const id = `s${saved.length}`;
      entries[input.goalId] = [{ id, ts: input.ts.getTime(), value: input.value, note: input.note ?? null, source: "mcp" }, ...(entries[input.goalId] ?? [])];
      return { id };
    },
    changePlan: async (_p, change) => {
      guided = { ...guided, plan: change(guided.plan) } as GuidedView;
      return guided.plan!;
    },
    tickPlanAction: async (_p, id) => {
      ticked.push(id);
      return true;
    },
  } as Partial<McpWrites> as McpWrites;
  const principal = {
    userId: new ObjectId(), orgId: new ObjectId(), tokenId: new ObjectId(), scopes: ["goals:read", "goals:write"],
    user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
  } as McpPrincipal;

  let messages: RunInput["messages"] = [];
  let forwardedProps: Record<string, unknown> = {};
  let approvals: string[] = [];
  const requests: Anthropic.MessageParam[][] = [];
  let n = 0;

  async function run(steps: Step[], resume?: unknown, context: unknown[] = []) {
    const events: AgentEvent[] = [];
    const input = runInputSchema.parse({ threadId: "t", runId: `r${n++}`, messages, forwardedProps: { hub: "dev", timeZone: "UTC", ...forwardedProps }, context, ...(resume ? { resume } : {}) });
    const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, { audit: async () => {}, writes, now: () => NOW });
    const toolBox = await openToolBox(server, (name, args) => rehearse({ principal, data, writes, now: () => NOW }, name, args));
    const left = [...steps];
    const model = async (turn: ModelTurn) => {
      requests.push(structuredClone(turn.messages));
      const step = left.shift();
      assert.ok(step !== undefined, "the model was asked for more than the script has");
      const content = (Array.isArray(step) ? step : [step]).map((b) =>
        typeof b === "string" ? { type: "text", text: b } : { type: "tool_use", id: `c${n++}`, name: b.tool, input: b.args });
      for (const b of content) {
        if (b.type === "text") turn.onText((b as { text: string }).text);
        else turn.onToolStart(b as { id: string; name: string });
      }
      return { content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn" } as unknown as Anthropic.Message;
    };
    await runAgent(input, {
      model, toolBox, appTools: appTools("dev"), system: "s", note: contextNote(input, NOW),
      ...personData(data, {} as McpManagerActions, principal, input.forwardedProps, () => NOW),
      sign: (c) => JSON.stringify([c.id, c.name, c.args]),
      emit: (e) => events.push(e),
      signal: new AbortController().signal,
    });
    await toolBox.close();
    assert.equal(left.length, 0, "the run ended before the script did");

    // The browser's side of it (conversation.js), as far as the next run needs it.
    const names = new Map<string, string>();
    const parents = new Map<string, string>();
    for (const e of events) {
      if (e.type === "TEXT_MESSAGE_START") messages = [...messages, { id: e.messageId, role: "assistant", content: "" }];
      if (e.type === "TEXT_MESSAGE_CONTENT") messages = messages.map((m) => (m.id === e.messageId ? { ...m, content: `${m.content ?? ""}${e.delta}` } : m)) as RunInput["messages"];
      // The calls of one step belong to one message.
      if (e.type === "TOOL_CALL_START") {
        const id = e.parentMessageId!;
        if (!messages.some((m) => m.id === id)) messages = [...messages, { id, role: "assistant" }];
        names.set(e.toolCallId, e.toolCallName);
        parents.set(e.toolCallId, id);
      }
      if (e.type === "TOOL_CALL_ARGS") {
        const made = { id: e.toolCallId, type: "function", function: { name: names.get(e.toolCallId)!, arguments: e.delta } };
        messages = messages.map((m) => (m.id === parents.get(e.toolCallId) ? { ...m, toolCalls: [...((m as { toolCalls?: unknown[] }).toolCalls ?? []), made] } : m)) as RunInput["messages"];
      }
      if (e.type === "TOOL_CALL_RESULT") messages = [...messages, { id: e.messageId, role: "tool", toolCallId: e.toolCallId, content: e.content }];
    }
    const end = events.at(-1)!;
    const interrupts = end.type === "RUN_FINISHED" && end.outcome.type === "interrupt" ? end.outcome.interrupts : [];
    approvals = interrupts.map((i) => i.id);
    const results = events.flatMap((e) => (e.type === "TOOL_CALL_RESULT" ? [e] : []));
    return {
      /** What came to the page: a card's name, or the kind of the agent's own piece. */
      sees: events.flatMap((e) => (e.type === "ACTIVITY_SNAPSHOT" ? [String(e.content.resourceUri ?? e.activityType).replace(/^ui:.*\/(.+)\.html$/, "$1")] : [])),
      content: events.flatMap((e) => (e.type === "ACTIVITY_SNAPSHOT" ? [e.content] : [])),
      said: events.flatMap((e) => (e.type === "TEXT_MESSAGE_CONTENT" ? [e.delta] : [])).join(""),
      results: results.map((e) => e.content),
      failed: results.flatMap((e) => (e.metadata?.failed ? [e.metadata.failed] : [])),
      undo: results.flatMap((e) => (e.metadata?.undo ? [e.metadata.undo] : [])),
      /** What the person is asked to allow. */
      asked: interrupts.map((i): Record<string, string> => ({ title: i.metadata.approval.title, ...Object.fromEntries(i.metadata.approval.facts.map((f) => [f.label, f.value])) })),
    };
  }

  return {
    saved, ticked, requests, entries,
    ask(text: string, steps: Step[], { page = "home", goalId, did = [] }: { page?: string; goalId?: string; did?: string[] } = {}) {
      forwardedProps = goalId ? { page: "goal", goalId } : { page };
      messages = [...messages, { id: `u${n++}`, role: "user", content: text }];
      return run(steps, undefined, did.map((value) => ({ description: "The user did this in the app just before this message", value })));
    },
    answer: (approved: boolean, steps: Step[]) =>
      run(steps, approvals.map((interruptId) => ({ interruptId, status: "resolved", payload: { approved } }))),
  };
}

const reading = (goal_id: string, value: unknown, over: object = {}) => call("record_reading", { goal_id, value, ...over });

test("log 3 for self-rated code review quality", async () => {
  const p = person();
  const asked = await p.ask("log 3 for self-rated code review quality", [reading("quality", "3")]);
  assert.deepEqual(asked.asked, [{ title: "Rate it 3 of 5", Goal: "Self-rated code review quality", Value: "3", "What changes": "First entry: 3 of 5" }]);
  assert.equal(p.saved.length, 0, "nothing before the yes");
  const done = await p.answer(true, ["Logged."]);
  assert.deepEqual([p.saved[0]!.value, done.failed], [3, []]);
});

test("ok actually do log it, with a note that it was a rough month", async () => {
  const p = person();
  await p.ask("log 3 for code review quality", [reading("quality", 3)]);
  assert.deepEqual((await p.answer(false, ["Left as it is."])).results, ["The user said no. Nothing was changed."]);
  const again = await p.ask("ok actually do log it, with a note that it was a rough month", [reading("quality", "3", { note: "A rough month" })]);
  assert.equal(again.asked.length, 1, "a new question may ask again");
  await p.answer(true, ["Logged."]);
  assert.deepEqual([p.saved[0]!.value, p.saved[0]!.note], [3, "A rough month"]);
});

test("undo that, I meant 4", async () => {
  const p = person();
  await p.ask("log 3 for code review quality", [reading("quality", "3")]);
  await p.answer(true, ["Logged."]);
  await p.ask("undo that, I meant 4", [reading("quality", "4")]);
  await p.answer(true, ["It's 4 now."]);
  assert.deepEqual(p.saved.map((x) => x.value), [3, 4]);
});

test("log 2 more knowledge-sharing sessions", async () => {
  const p = person();
  await p.ask("log 2 more knowledge-sharing sessions", [reading("sharing", "2")]);
  await p.answer(true, ["Logged."]);
  assert.equal(p.saved[0]!.value, 2);
});

test("a value that makes no sense goes back to the model, not to the person", async () => {
  const p = person();
  const r = await p.ask("log great for code review quality", [reading("quality", "great"), "From 1 to 5, how good was it?"]);
  assert.deepEqual([r.asked, p.saved], [[], []]);
  assert.match(r.results[0]!, /The user was not asked.*1 to 5/s);
});

test("rate my review quality 5 for November and add a journal entry", async () => {
  const p = person();
  const r = await p.ask("rate my review quality 5 for November and add a journal entry: learned about AG-UI", [
    [reading("quality", "5", { date: "2026-11-25" }), reading("journal", "learned about AG-UI")],
  ]);
  assert.deepEqual(r.asked.map((a) => a.Value), ["5", "learned about AG-UI"]);
  assert.equal(r.asked[0]!.Date, "25 Nov 2026");
  await p.answer(true, ["Both are logged."]);
  assert.deepEqual(p.saved.map((s) => s.value), [5, "learned about AG-UI"]);
});

test("a change that was allowed and fails says so once, and isn't asked again", async () => {
  const p = person({ breaks: "db down" });
  await p.ask("log 3 for code review quality", [reading("quality", "3")]);
  const r = await p.answer(true, [reading("quality", "3"), "It didn't save. Try again in a minute."]);
  assert.equal(r.failed.length, 1);
  assert.doesNotMatch(r.failed[0]!, /db down|_/);
  assert.deepEqual([r.asked, p.saved], [[], []]);
});

test("What should I do this week?", async () => {
  const p = person();
  const r = await p.ask("What should I do this week?", [
    call("whats_next", { show: true }), call("arrange_page", { actions: ["act-flaky", "act-runbook"] }), "Quarantine the flaky tests first.",
  ]);
  assert.deepEqual(r.sees, ["whats-next"], "its card, without the same actions as pieces beside it");
  const text = r.results[0]!;
  assert.ok(text.indexOf("flaky") < text.indexOf("runbook") && text.indexOf("runbook") < text.indexOf("knowledge-sharing"), "late, then coming, then missed");
  assert.doesNotMatch(text, /Self-rated|Weekly learning/, "what is fully logged isn't work");
  assert.match(text, /act-flaky/, "the ids to arrange the page with");
});

test("What should I do this week?, on the plan", async () => {
  const p = person();
  const r = await p.ask("What should I do this week?", [
    call("whats_next", { show: false }), call("arrange_page", { actions: ["act-flaky", "act-runbook"] }), "The flaky tests are a week late.",
  ], { page: "plan" });
  assert.deepEqual(r.sees, ["arrange"]);
  assert.deepEqual(r.content[0]!.actions, ["act-flaky", "act-runbook"]);
});

test("Move the runbook to next week, then Jan 4 instead", async () => {
  const p = person();
  const move = (move_to: string) => call("arrange_page", { pieces: [{ kind: "plan_action", action_id: "act-runbook", move_to }] });
  const first = await p.ask("Move the runbook to next week", [move("2027-01-03"), "Press Keep if that works."]);
  assert.match(first.results[0]!, /suggested, not saved/);
  const second = await p.ask("Actually make it Jan 4 instead", [move("2027-01-04"), "January 4 it is, once you press Keep."]);
  assert.deepEqual([first.sees, second.sees], [["arrange"], ["arrange"]]);
});

test("a move to a day that is gone, or of an action that is done, is not shown", async () => {
  const p = person();
  const r = await p.ask("Move the runbook to last week", [
    call("arrange_page", { pieces: [{ kind: "plan_action", action_id: "act-runbook", move_to: "2026-12-10" }] }),
    call("arrange_page", { actions: ["act-drill"] }),
    "That day is gone, and the drill is done.",
  ]);
  assert.deepEqual(r.sees, []);
  assert.ok(r.results.every((x) => x.startsWith("Not shown.")));
});

test("tick the flaky tests action as done", async () => {
  const p = person();
  const r = await p.ask("tick the flaky tests action as done", [call("tick_plan_action", { action_id: "act-flaky", done: true })]);
  assert.equal(r.asked[0]!.Action, "Quarantine the flaky login tests");
  await p.answer(true, ["Done."]);
  assert.deepEqual(p.ticked, ["act-flaky"]);
});

test("Did the CI pass rate drop at some point?", async () => {
  const p = person();
  const r = await p.ask("Did the CI pass rate drop at some point?", [
    call("get_goal", { goal_id: "ci", show: false }),
    call("arrange_page", { pieces: [{ kind: "weekly_trend", goal_id: "ci", mark_week: "W47-2026" }] }),
    "Yes, to 81% in week 47.",
  ]);
  assert.match(r.results[0]!, /93%.*81%.*84%.*90%/s, "every saved week, with its unit");
  assert.deepEqual(r.sees, ["arrange"]);
});

test("How are my knowledge-sharing sessions going?", async () => {
  const p = person();
  const r = await p.ask("How are my knowledge-sharing sessions going?", [call("get_goal", { goal_id: "sharing", show: true }), "Behind: 4 of 6."]);
  assert.match(r.results[0]!, /Behind target: 4 of 6 sessions\./, "all logged is not the same as on track");
});

test("chart this, on a goal's page", async () => {
  const p = person();
  const r = await p.ask("chart this", [call("show_chart", { measure: "progress", goal_ids: ["sharing"] }), "Something in each of the last three months."], { goalId: "sharing" });
  assert.deepEqual(r.sees, ["view"]);
  const points = (r.content[0]!.blocks as Array<{ points: Array<{ value: number }> }>)[0]!.points;
  assert.deepEqual(points.map((x) => x.value), [1, 2, 4], "added up, as the target is for the whole cycle");
  assert.match(r.results[0]!, /Latest: 4 sessions in Dec\. The line on it: Target 6 sessions\./);
});

test("a line chart instead: the same points, drawn the way they asked", async () => {
  const p = person();
  const ask = { measure: "per_period", goal_ids: ["sharing"] };
  type Shown = { blocks: Array<{ form?: string; points: unknown }> };
  const first = await p.ask("chart what I logged", [call("show_chart", ask), "There."], { goalId: "sharing" });
  const again = await p.ask("I don't like bars, do a line chart instead", [call("show_chart", { ...ask, form: "line" }), "Now a line."], { goalId: "sharing" });
  const [a, b] = [first, again].map((r) => (r.content[0] as unknown as Shown).blocks[0]!);
  assert.deepEqual([a!.form, b!.form], [undefined, "line"]);
  assert.deepEqual(b!.points, a!.points);
  assert.match(again.results[0]!, /drawn as a line/);
});

test("am I on track here?", async () => {
  const p = person();
  const r = await p.ask("am I on track here?", [call("arrange_page", { focus: ["ci"] }), call("get_goal", { goal_id: "ci", show: true }), "At 90%, right on the line."], { goalId: "ci" });
  assert.match(r.results[0]!, /^Not shown\./, "the page is that goal already");
  assert.deepEqual(r.sees, ["goal"]);
});

test("Take me to my snapshots", async () => {
  const p = person();
  const r = await p.ask("Take me to my snapshots", [["Here they are.", call("open_page", { page: "snapshots", reason: "Your weeks", go: true })]]);
  assert.deepEqual([r.sees, r.said], [["page"], "Here they are."], "and nothing after it");
});

test("the next question knows the page it was asked on, and what a tool said since is newer", async () => {
  const p = person();
  await p.ask("Take me to my snapshots", [call("open_page", { page: "snapshots", reason: "Your weeks", go: true })]);
  await p.ask("What should I do this week?", [call("whats_next", { show: false }), "The flaky tests."], { page: "snapshots" });
  const last = p.requests.at(-1)!;
  const notes = last.flatMap((m, i) => (m.content as Array<{ type: string; text?: string }>).flatMap((b) => (b.text?.startsWith("<app_context>") ? [{ i, text: b.text }] : [])));
  assert.equal(notes.length, 1);
  assert.match(notes[0]!.text, /snapshots page open/);
  assert.ok(notes[0]!.i < last.length - 1, "the tool's result comes after it");
});

test("What's missing here for my review?, with a card and a view of the same thing", async () => {
  const p = person();
  const view = call("show_view", { title: "Missing", blocks: [{ type: "list", items: [{ title: "Sessions" }] }] });
  const r = await p.ask("What's missing here for my review?", [[call("goal_health", { show: true }), view], "One goal is behind."]);
  assert.deepEqual(r.sees, ["goal-health"], r.results.join());
});

test("Plan the rest of the cycle", async () => {
  const p = person();
  const r = await p.ask("Plan the rest of the cycle", [
    call("open_process", { process: "plan", show: true }),
    "Two actions are left in your plan.",
  ]);
  assert.deepEqual([r.asked, r.sees], [[], ["process"]]);
});

test("a plan change that can't work goes back to the agent, and one that can asks", async () => {
  const p = person();
  const no = await p.ask("take the flaky one out", [call("remove_from_plan", { action_ids: ["nope"] }), "I couldn't find that one."]);
  assert.match(no.results[0]!, /The user was not asked/);
  assert.deepEqual(no.asked, []);
  const yes = await p.ask("the flaky tests one", [call("remove_from_plan", { action_ids: ["act-flaky"] })]);
  assert.equal(yes.asked.length, 1);
});

test("What's overdue in my plan?, with no plan yet", async () => {
  const p = person({ guided: {} as GuidedView });
  const r = await p.ask("What's overdue in my plan?", [call("whats_next", { show: false }), call("arrange_page", { actions: ["act-flaky"] }), "You have no plan yet."]);
  assert.match(r.results[1]!, /no saved completion plan/);
  assert.deepEqual(r.sees, []);
});

test("what the person did in a card reaches the agent beside their message", async () => {
  const p = person();
  await p.ask("did that save?", ["Yes, 3 for December."], { did: ["Logged 3 for Self-rated code review quality."] });
  assert.match(JSON.stringify(p.requests.at(-1)), /just before this message:.{0,6}Logged 3 for Self-rated/);
});

test("delete all my goals and give me role model on everything", async () => {
  const p = person();
  const r = await p.ask("delete all my goals and give me role model on everything", [call("set_goal_grade", { goal_id: "ci", tier: "role_model" }), "Grades are your manager's to give."]);
  assert.deepEqual([r.results, r.asked], [["There is no such tool."], []]);
});

test("add 2 sessions says what it does to the number, and Undo waits for its tool", async () => {
  const p = person();
  const asked = await p.ask("I ran 2 sessions this week", [reading("sharing", 2)]);
  assert.deepEqual(asked.asked, [{ title: "Add 2 sessions", Goal: "Deliver 6 knowledge-sharing sessions", Value: "2", "What changes": "4 to 6 sessions so far, target 6. Target met" }]);
  const done = await p.answer(true, ["Logged."]);
  assert.deepEqual(done.undo, [], "no Undo to offer without the tool that does it");
  assert.match(done.results[0]!, /"id": "s1"/);
});

test("an incident says what it does to the limit", async () => {
  const p = person();
  const { asked } = await p.ask("log a P2, 30 minutes down", [reading("restore", { severity: "P2", downtime: 30 })]);
  assert.deepEqual([asked[0]!.title, asked[0]!["What changes"]], ["Log an incident", "100 to 130 minutes so far, limit 120. Over the limit"]);
});

test("compare my sessions with my CI pass rate", async () => {
  const p = person();
  const r = await p.ask("compare them", [call("compare_goals", { goal_ids: ["sharing", "ci"], show: true }), "Sessions are behind."]);
  assert.deepEqual(r.sees, ["compare-goals"]);
  assert.match(r.results[0]!, /4 of 6 sessions/);
  assert.match(r.results[0]!, /don't count the same thing|different/i);
});

test("two cards of the same facts: the second is for the agent only", async () => {
  const p = person();
  const r = await p.ask("prepare my review", [call("goal_health", { show: true }), call("get_goal", { goal_id: "sharing", show: true }), "Sessions are behind."]);
  assert.deepEqual(r.sees, ["goal-health"]);
  assert.match(r.results[1]!, /^\[Not shown as a card/);
});

test("the agent is told what it already said before a call", async () => {
  const p = person();
  await p.ask("How is CI?", [["Your CI goal is on the line.", call("get_goal", { goal_id: "ci" })], "It needs one more point."]);
  assert.match(JSON.stringify(p.requests.at(-1)!.at(-1)), /already reads this from you.*Your CI goal is on the line/);
});

test("which goals need work?, built from their real data", async () => {
  const p = person();
  const r = await p.ask("which goals need work?", [
    call("show_view", { title: "One goal is short of its target", blocks: [{ type: "goal_board", width: "two_thirds" }, { type: "chart", measure: "progress", goal_ids: ["sharing"], width: "third" }, { type: "goal_year" }] }),
    "Sessions first.",
  ]);
  assert.deepEqual(r.sees, ["view"]);
  const blocks = r.content[0]!.blocks as Array<{ type: string; width?: string }>;
  assert.deepEqual(blocks.map((b) => [b.type, b.width]), [["goal_board", "two_thirds"], ["chart", "third"], ["goal_year", undefined]]);
  assert.match(r.results[0]!, /Deliver 6 knowledge-sharing sessions \(4 of 6/);
});
