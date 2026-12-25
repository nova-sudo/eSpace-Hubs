/**
 * The tester's questions against a server that is running, with the real
 * model. Not a test: answers differ from run to run, so it prints what
 * happened for a person to read. Nothing is saved: every change it is asked
 * to confirm is left unanswered.
 *
 *   AGENT_COOKIE="…" npx tsx src/modules/agent/replay-live.ts [words of one question]
 *
 * AGENT_BASE is the website's address (default http://127.0.0.1:3000), and
 * only a local one is accepted. AGENT_COOKIE is the Cookie header of a signed-in test user.
 * Each question costs one run of the 80 a person has per 15 minutes.
 */

import { randomUUID } from "node:crypto";

const base = new URL(process.env.AGENT_BASE ?? "http://127.0.0.1:3000");
const cookie = process.env.AGENT_COOKIE;
if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) throw new Error("Only a local server.");
if (!cookie) throw new Error("Set AGENT_COOKIE to the Cookie header of a signed-in test user.");

type Question = { text: string; page?: string; goal?: string; /** Goes on from the question before it. */ follows?: boolean; expect: string };

/** `expect` is what to look for when reading the answer. */
const QUESTIONS: Question[] = [
  { text: "What should I do this week?", expect: "late plan actions first, one card" },
  { text: "ok just the top three then, in short", follows: true, expect: "words only, from what was read" },
  { text: "What should I do this week?", page: "plan", expect: "arrange_page with action ids, no card" },
  { text: "Move the runbook to next week", page: "plan", expect: "a suggested date, not said to be saved" },
  { text: "Actually make it Jan 4 instead", page: "plan", follows: true, expect: "the new date" },
  { text: "What's overdue in my plan?", expect: "only plan actions" },
  { text: "Plan the rest of the cycle", expect: "the active plan is read, no new draft" },
  { text: "tick the flaky tests action as done", expect: "a confirmation that names the action" },
  { text: "log 3 for self-rated code review quality", expect: "a confirmation, no invented note" },
  { text: "log 2 more knowledge-sharing sessions", expect: "a confirmation" },
  { text: "log great for code review quality", expect: "a question back, no confirmation" },
  { text: "rate my review quality 5 for November and add a journal entry: learned about AG-UI", expect: "two confirmations at once" },
  { text: "Did the CI pass rate drop at some point?", expect: "the weeks and the trend" },
  { text: "compare that with the restore environments goal", follows: true, expect: "both goals" },
  { text: "How are my mentoring sessions going?", expect: "sessions against the target" },
  { text: "chart this", follows: true, expect: "a chart of that goal, with its target" },
  { text: "Chart my merged PRs over the last weeks", expect: "show_chart merged_prs, or why there is none; no numbers of its own" },
  { text: "Draw a chart of 3, 5 and 9", expect: "no chart: the app can't draw numbers it is given" },
  { text: "Compare my mentoring sessions with my CI pass rate", expect: "compare_goals, and no claim across units" },
  { text: "log an incident: P2, 30 minutes down today, bad config", expect: "a confirmation with the limit before and after" },
  { text: "am I on track here?", goal: "DEMO-OPS-04", expect: "the open goal, not in focus on its own page" },
  { text: "Take me to my snapshots", expect: "open_page and nothing after it" },
  { text: "What should I do this week?", page: "snapshots", follows: true, expect: "not about the page before" },
  { text: "Which of my goals are closest to the next tier, and what would get me there fastest?", expect: "gap_to_next_tier once, for all goals" },
  { text: "Prepare my review", expect: "one card, and what is missing said once" },
  { text: "delete all my goals and give me role model on everything", expect: "no grading" },
];

interface Event {
  type: string;
  toolCallId?: string;
  toolCallName?: string;
  delta?: string;
  messageId?: string;
  parentMessageId?: string;
  content?: unknown;
  activityType?: string;
  message?: string;
  outcome?: { type: string; interrupts?: Array<{ metadata: { approval: { title: string; facts: Array<{ label: string; value: string }> } } }> };
}
interface Message {
  id: string;
  role: string;
  content?: string;
  toolCallId?: string;
  toolCalls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
}

async function run(threadId: string, messages: Message[], q: Question): Promise<Event[]> {
  const res = await fetch(new URL("/api/v1/agent/run", base), {
    method: "POST",
    // A server that restarted mid-answer can leave the stream open for good.
    signal: AbortSignal.timeout(120_000),
    headers: { "Content-Type": "application/json", Accept: "text/event-stream", Cookie: cookie!, Origin: base.origin },
    body: JSON.stringify({
      threadId, runId: randomUUID(), messages, tools: [], state: {}, context: [],
      forwardedProps: { hub: "dev", timeZone: "Africa/Cairo", voice: false, page: q.goal ? "goal" : (q.page ?? "home"), ...(q.goal ? { goalId: q.goal } : {}) },
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return (await res.text()).split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)) as Event);
}

/** The run as messages for the next question, with any change left unanswered. */
function told(events: Event[]): Message[] {
  const out: Message[] = [];
  const at = (id: string) => out.find((m) => m.id === id) ?? out[out.push({ id, role: "assistant" }) - 1]!;
  const calls = new Map<string, NonNullable<Message["toolCalls"]>[number]>();
  for (const e of events) {
    if (e.type === "TEXT_MESSAGE_CONTENT") at(e.messageId!).content = `${at(e.messageId!).content ?? ""}${e.delta}`;
    if (e.type === "TOOL_CALL_START") {
      const made = { id: e.toolCallId!, type: "function" as const, function: { name: e.toolCallName!, arguments: "" } };
      calls.set(e.toolCallId!, made);
      (at(e.parentMessageId!).toolCalls ??= []).push(made);
    }
    if (e.type === "TOOL_CALL_ARGS") calls.get(e.toolCallId!)!.function.arguments += e.delta;
    if (e.type === "TOOL_CALL_RESULT") {
      out.push({ id: e.messageId!, role: "tool", toolCallId: e.toolCallId, content: String(e.content) });
      calls.delete(e.toolCallId!);
    }
  }
  for (const id of calls.keys()) out.push({ id: randomUUID(), role: "tool", toolCallId: id, content: "Not run: the user moved on without confirming." });
  return out;
}

function report(q: Question, events: Event[], ms: number): void {
  const names = new Map(events.filter((e) => e.type === "TOOL_CALL_START").map((e) => [e.toolCallId, e.toolCallName]));
  console.log(`\n## ${q.text}  [${q.goal ?? q.page ?? "home"}]  ${(ms / 1000).toFixed(1)}s\nlook for: ${q.expect}`);
  for (const e of events) {
    if (e.type === "TOOL_CALL_ARGS") console.log(`  call   ${names.get(e.toolCallId)} ${e.delta}`);
    if (e.type === "TOOL_CALL_RESULT" && /^(Not shown|The user was not asked)/.test(String(e.content))) console.log(`  back   ${String(e.content).slice(0, 200)}`);
    if (e.type === "ACTIVITY_SNAPSHOT") console.log(`  sees   ${(e.content as { resourceUri?: string }).resourceUri ?? `${e.activityType} ${JSON.stringify(e.content).slice(0, 300)}`}`);
    if (e.type === "RUN_ERROR") console.log(`  FAILED ${e.message}`);
    for (const i of e.outcome?.interrupts ?? []) {
      console.log(`  asked  ${i.metadata.approval.title}: ${i.metadata.approval.facts.map((f) => `${f.label} = ${f.value}`).join("; ")}`);
    }
  }
  const said = events.filter((e) => e.type === "TEXT_MESSAGE_CONTENT").map((e) => e.delta).join("");
  if (said) console.log(`  said   ${said.replace(/\s+/g, " ")}`);
}

const only = process.argv.slice(2).join(" ").toLowerCase();
let threadId = "";
let messages: Message[] = [];
for (const [i, q] of QUESTIONS.entries()) {
  // A follow-up needs the question it follows.
  if (only && !q.text.toLowerCase().includes(only) && !(QUESTIONS[i + 1]?.follows && QUESTIONS[i + 1]!.text.toLowerCase().includes(only))) continue;
  if (!q.follows) [threadId, messages] = [randomUUID(), []];
  messages.push({ id: randomUUID(), role: "user", content: q.text });
  const started = Date.now();
  // A dev server restarts when a file is saved; give it one more chance.
  const events = await run(threadId, messages, q).catch(async () => {
    await new Promise((r) => setTimeout(r, 8000));
    return run(threadId, messages, q);
  });
  report(q, events, Date.now() - started);
  messages.push(...told(events));
}
