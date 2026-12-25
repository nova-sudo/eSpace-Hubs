import test from "node:test";
import assert from "node:assert/strict";
import { applyEvent, arrangeFromEvent, canPick, closeNote, continueTurn, currentStep, emptyConversation, failTurn, markUndone, onlyWords, openNotes, pressNote, replayTurn, runInput, saidParts, shownExchange, shownParts, spokenText, startTurn, stopTurn } from "./conversation.js";
import { EMPTY } from "../../lib/arrangement.js";
import { exchangeAfterLeaving } from "./presence-flags.js";
import { noteTint, tintOf } from "./note-tint.js";
import { modesFor } from "./agent-modes.js";
import { pageContext } from "./page-context.js";
import { answerCard, linkTarget } from "./card-host.js";
import { ownTitle } from "./view-titles.js";
import { noteArrival, takeArrival } from "./arrivals.js";
import { readEventStream } from "./event-stream.js";

const play = (c, events) => events.reduce(applyEvent, c);
const asked = (text = "How am I doing?") => startTurn(emptyConversation("t1"), { id: "u1", text });
const call = (id, name, args, parent = "a1") => [
  { type: "TOOL_CALL_START", toolCallId: id, toolCallName: name, parentMessageId: parent, metadata: { title: "Checking goals" } },
  { type: "TOOL_CALL_ARGS", toolCallId: id, delta: args },
  { type: "TOOL_CALL_END", toolCallId: id },
];
const lastTurn = (c) => c.turns.at(-1);

test("a run becomes the parts on screen and the messages for the next run", () => {
  let c = play(asked(), call("c1", "goal_health", '{"show":true}'));
  assert.equal(currentStep(lastTurn(c)), "Checking goals");
  c = play(c, [
    { type: "TOOL_CALL_RESULT", messageId: "r1", toolCallId: "c1", content: "2 behind" },
    { type: "ACTIVITY_SNAPSHOT", messageId: "ui1", activityType: "mcp-apps", content: { resourceUri: "ui://x/goal-health.html" } },
    { type: "TEXT_MESSAGE_START", messageId: "a2", role: "assistant" },
    { type: "TEXT_MESSAGE_CONTENT", messageId: "a2", delta: "Two goals " },
    { type: "TEXT_MESSAGE_CONTENT", messageId: "a2", delta: "are **behind**." },
    { type: "TEXT_MESSAGE_END", messageId: "a2" },
    { type: "RUN_FINISHED" },
  ]);
  assert.deepEqual(lastTurn(c).parts.map((p) => p.kind), ["step", "mcp-apps", "text"]);
  assert.equal(lastTurn(c).status, "done");
  assert.equal(spokenText(lastTurn(c)), "Two goals are behind.");
  assert.deepEqual(c.messages.map((m) => m.role), ["user", "assistant", "tool", "assistant"]);
  assert.deepEqual(c.messages[1].toolCalls[0].function, { name: "goal_health", arguments: '{"show":true}' });
});

test("the agent's words go above the cards they are about", () => {
  const parts = [["a", "text"], ["s", "step"], ["b", "mcp-apps"], ["c", "view"], ["d", "text"], ["e", "choices"], ["f", "text"]].map(([id, kind]) => ({ id, kind }));
  assert.deepEqual(shownParts(parts).map((p) => p.id), ["a", "d", "b", "c", "e", "f"]);
});

test("talking past an approval answers it with a no", () => {
  const waiting = play(asked("Delete it"), [
    ...call("c1", "delete_goal", "{}"),
    { type: "RUN_FINISHED", outcome: { type: "interrupt", interrupts: [{ id: "approve:x", toolCallId: "c1" }] } },
  ]);
  assert.equal(lastTurn(waiting).status, "waiting");
  const c = startTurn(waiting, { id: "u2", text: "Wait, show me first" });
  assert.equal(c.turns[0].status, "done");
  assert.deepEqual(c.turns[0].interrupts, []);
  const answer = c.messages.find((m) => m.role === "tool");
  assert.equal(answer.toolCallId, "c1");
  assert.match(answer.content, /^Not run/);
});

test("only a running turn can be stopped", () => {
  assert.equal(lastTurn(stopTurn(asked())).status, "stopped");
  const done = play(asked(), [{ type: "RUN_FINISHED" }]);
  assert.equal(stopTurn(done), done);
});

test("tool results from older turns are shortened, recent ones are not", () => {
  let c = emptyConversation("t1");
  for (let i = 0; i < 5; i++) {
    c = play(startTurn(c, { id: `u${i}`, text: "Again" }), [
      ...call(`c${i}`, "get_goal", "{}", `a${i}`),
      { type: "TOOL_CALL_RESULT", messageId: `r${i}`, toolCallId: `c${i}`, content: "x".repeat(5000) },
      { type: "RUN_FINISHED" },
    ]);
  }
  const tools = runInput(c, { runId: "r", hub: "dev", timeZone: "UTC" }).messages.filter((m) => m.role === "tool");
  assert.deepEqual(tools.map((m) => m.content.length < 2000), [true, true, false, false, false]);
});

test("events split anywhere across chunks are read whole", async () => {
  const bytes = new TextEncoder().encode(': hi\n\ndata: {"type":"A","delta":"é"}\n\ndata: {"type":"B"}\n\n');
  const body = new ReadableStream({
    start(controller) {
      for (const b of bytes) controller.enqueue(new Uint8Array([b]));
      controller.close();
    },
  });
  const seen = [];
  await readEventStream(body, (e) => seen.push(e));
  assert.deepEqual(seen, [{ type: "A", delta: "é" }, { type: "B" }]);
});

test("a server that goes quiet ends the reading instead of leaving it open", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start: (c) => c.enqueue(new TextEncoder().encode('data: {"type":"A"}\n\n')),
    cancel: () => { cancelled = true; },
  });
  const seen = [];
  await readEventStream(body, (e) => seen.push(e), 20);
  assert.deepEqual([seen, cancelled], [[{ type: "A" }], true]);
});

test("a line said again after a lookup shows once, and news stays", () => {
  const says = (...texts) => saidParts(texts.map((text, i) => ({ id: `t${i}`, kind: "text", text }))).map((p) => p.id);
  assert.deepEqual(says("Your sessions goal is behind: 4 of 6.", "Your knowledge-sharing sessions goal is behind: 4 of 6 with 6 days left."), ["t1"]);
  assert.deepEqual(says("CI is at 90%, on the line.", "Sessions are behind: 4 of 6."), ["t0", "t1"]);
  assert.deepEqual(says("Your goal is at 4 of 6 now.", "Your goal is at 5 of 6 now."), ["t0", "t1"], "a number that changed is news");
});

test("a saved entry can be taken back once, on whichever answer it is", () => {
  const undo = { goalId: "g1", entryId: "e1", what: "25 Dec 2026: 2", goal: "Sessions" };
  let c = play(asked(), [
    ...call("c1", "record_reading", "{}"),
    { type: "TOOL_CALL_RESULT", messageId: "r1", toolCallId: "c1", content: "ok", metadata: { undo } },
    { type: "RUN_FINISHED" },
  ]);
  assert.deepEqual(shownParts(lastTurn(c).parts).map((p) => p.undo), [undo]);
  c = markUndone(startTurn(c, { id: "u9", text: "Next" }), "c1");
  assert.equal(c.turns[0].parts.find((p) => p.id === "c1").undo.done, true);
});

test("a card can only open web pages, and our own in place", () => {
  const origin = "https://hubs.example";
  assert.deepEqual(linkTarget("https://hubs.example/dev/goals?x=1", origin), { path: "/dev/goals?x=1" });
  assert.equal(linkTarget("https://github.com/a/b", origin).href, "https://github.com/a/b");
  assert.equal(linkTarget("javascript:alert(1)", origin), null);
  assert.equal(linkTarget("data:text/html,x", origin), null);
});

test("a card's request it has no right to is refused", async () => {
  const sent = [];
  await answerCard({ jsonrpc: "2.0", id: 7, method: "session/steal" }, { post: (m) => sent.push(m) });
  assert.equal(sent[0].id, 7);
  assert.ok(sent[0].error);
});

test("the chosen mode reaches the agent as a note, not in the person's words", () => {
  const [ask, log] = modesFor("dev");
  const input = (mode) => runInput(startTurn(emptyConversation("t1"), { id: "u1", text: "Merged the refund flow", intent: mode.intent }), { runId: "r", hub: "dev", timeZone: "UTC" });
  assert.deepEqual(input(ask).context, []);
  assert.equal(input(log).context[0].value, log.intent);
  assert.equal(input(log).messages[0].content, "Merged the refund flow");
});

test("every hub gets the same three modes", () => {
  for (const hub of ["dev", "manager", "other"]) assert.deepEqual(modesFor(hub).map((m) => m.label), ["Ask", "Log work", "Get ready"]);
});

test("the open page and goal are read from the address and sent with the run", () => {
  assert.deepEqual(pageContext("/dev"), { page: "home" });
  assert.deepEqual(pageContext("/dev/plan"), { page: "plan" });
  assert.deepEqual(pageContext("/dev/goals/g_12"), { page: "goal", goalId: "g_12" });
  assert.deepEqual(pageContext("/dev/goals", "?goal=asg_9"), { page: "goal", goalId: "asg_9" });
  assert.deepEqual(pageContext("/dev/goals/a%20b"), { page: "goals" });
  const c = startTurn(emptyConversation("t1"), { id: "u1", text: "Fill this in" });
  assert.deepEqual(runInput(c, { runId: "r", hub: "dev", ...pageContext("/dev/goals/g_12") }).forwardedProps, { hub: "dev", timeZone: undefined, voice: false, page: "goal", goalId: "g_12" });
  assert.equal("page" in runInput(c, { runId: "r", hub: "dev" }).forwardedProps, false);
});

const shown = (activityType, content, id = "ui1") => ({ type: "ACTIVITY_SNAPSHOT", messageId: id, activityType, content });
const ARR = { focus: ["g1"], pieces: [{ kind: "plan_action", action_id: "a1", move_to: "2026-12-03" }], keep_cards: false };

test("what the agent shows lands on the page; choices, links and text don't", () => {
  const s = arrangeFromEvent(EMPTY, "u1", shown("arrange", ARR));
  assert.deepEqual([s.focus, s.suggestion.to], [["g1"], "2026-12-03"]);
  assert.equal(arrangeFromEvent(s, "u1", shown("view", { title: "x", blocks: [] }, "v1")).pieces.length, 2);
  for (const e of [shown("choices", {}), shown("page", {}), { type: "RUN_ERROR", message: "x" }, { type: "RUN_FINISHED" }])
    assert.equal(arrangeFromEvent(s, "u1", e), s);
});

test("an earlier answer comes back without offering its move again", () => {
  const turn = lastTurn(play(asked(), [shown("arrange", ARR), shown("view", { title: "x", blocks: [] }, "v1")]));
  const s = replayTurn(turn);
  assert.deepEqual([s.focus, s.pieces.map((p) => p.key), s.suggestion], [["g1"], ["plan:a1", "card:v1"], null]);
});

test("an earlier answer brings its plan actions back, also one from before there were any", () => {
  const replay = (content) => replayTurn(lastTurn(play(asked(), [shown("arrange", content)]))).actions;
  assert.deepEqual([replay({ ...ARR, actions: ["a1"] }), replay(ARR)], [["a1"], []]);
});

test("the next run says what is showing", () => {
  const input = runInput(asked(), { runId: "r", hub: "dev", showing: "In focus: g1" });
  assert.deepEqual(input.context.at(-1), { description: "What the page is showing now", value: "In focus: g1" });
  assert.deepEqual(runInput(asked(), { runId: "r", hub: "dev", showing: null }).context, []);
});

test("leaving a page keeps an answer that is still coming or waiting", () => {
  const t = (status) => ({ id: "u1", status });
  assert.deepEqual(["running", "waiting", "done", "error"].map((s) => exchangeAfterLeaving(t(s))), ["u1", "u1", null, null]);
});

test("the dock shows the exchange asked for, or one that isn't finished", () => {
  const t = (id, status) => ({ id, status });
  assert.equal(shownExchange([t("a", "done"), t("b", "done")], "a").id, "a");
  assert.equal(shownExchange([t("a", "done"), t("b", "done")], null), null);
  assert.equal(shownExchange([t("a", "done"), t("b", "waiting")], null).id, "b");
  assert.equal(shownExchange([], null), null);
});

test("closing a note takes it off the page and changes nothing the agent is sent", () => {
  let c = startTurn(emptyConversation("t"), { id: "a", text: "One" });
  c = applyEvent(c, { type: "RUN_FINISHED" });
  const ask = (x) => runInput(x, { runId: "r", hub: "dev", timeZone: "UTC" });
  const closed = closeNote(c, "a");
  assert.deepEqual(openNotes(closed), []);
  assert.deepEqual(ask(closed), ask(c));
  const next = startTurn(closed, { id: "b", text: "Two" });
  assert.deepEqual(openNotes(next).map((t) => t.id), ["b"]);
  assert.deepEqual(openNotes(closeNote(next, "b")).map((t) => t.id), ["b"], "still running");
  const { closed: _gone, ...old } = c;
  assert.deepEqual(openNotes(old).map((t) => t.id), ["a"], "saved before notes could be closed");
});

test("a note's colour is calm for an answer, and only says so when it needs the person or failed", () => {
  assert.deepEqual([0, 1, 2, 3].map(tintOf), ["sky", "mint", "lav", "sky"]);
  assert.deepEqual(["running", "done", "stopped", "waiting", "error"].map((s) => noteTint(s, "mint")), ["mint", "mint", "mint", "lemon", "peach"]);
});

test("no other note can be picked while one is running or needs the person", () => {
  const can = (status) => canPick([{ id: "a", status: "done" }, { id: "b", status }]);
  assert.deepEqual(["running", "waiting", "done", "stopped", "error"].map(can), [false, false, true, true, true]);
  assert.equal(canPick([]), true);
});

test("an answer is only words when it put nothing on the page and has ended", () => {
  const t = (status, ...kinds) => ({ status, parts: kinds.map((kind) => ({ kind })) });
  assert.equal(onlyWords(t("done", "step", "text", "choices")), true);
  assert.deepEqual([t("done", "arrange"), t("done", "view"), t("done", "mcp-apps"), t("running", "text"), t("error", "text"), undefined].map(onlyWords), [false, false, false, false, false, false]);
});

test("pressing a note picks it, brings back what it lost, or puts a note in words away", () => {
  const goal = { id: "a", status: "done", parts: [{ kind: "arrange" }] };
  const words = { id: "b", status: "done", parts: [{ kind: "text" }] };
  const press = (turn, over) => pressNote(turn, { shownId: turn.id, locked: false, showing: false, ...over });
  assert.equal(press(goal, { shownId: null }), "pick");
  assert.equal(press(goal, { shownId: "b", locked: true }), null);
  assert.equal(press(goal), "pick", "left Home and came back: its goal is gone");
  assert.equal(press({ ...goal, status: "running" }, { locked: true }), "pick");
  assert.equal(press(goal, { showing: true }), null);
  assert.equal(press(words), "unpick");
  assert.equal(press(words, { showing: true }), "unpick", "a used card of an earlier answer stays");
  assert.equal(press({ ...words, status: "waiting" }, { locked: true }), null);
});

test("a page linked twice in one answer is one link, with the last reason", () => {
  const link = (id, page) => ({ id, kind: "page", content: { page, reason: id } });
  const parts = [link("a", "plan"), { id: "b", kind: "text", text: "Next" }, link("c", "evidence"), link("d", "plan")];
  assert.deepEqual(shownParts(parts).map((p) => p.id), ["b", "c", "d"]);
});

test("a view's title isn't printed again over its parts", () => {
  const view = "Reviews given per month";
  assert.equal(ownTitle("Reviews given per month", view), null);
  assert.equal(ownTitle(" reviews given per month. ", view), null);
  assert.equal(ownTitle("By repository", view), "By repository");
  assert.equal(ownTitle("تقدم الأسبوع", "تقدم الشهر"), "تقدم الأسبوع");
  assert.equal(ownTitle(undefined, view), null);
});

test("what the person did in a card is told once, with their next message", () => {
  const ask = (c) => runInput(c, { runId: "r", hub: "dev", timeZone: "UTC" }).context.map((x) => x.value);
  const done = (c) => play(c, [{ type: "RUN_FINISHED" }]);
  let c = done(asked());
  c = startTurn({ ...c, notes: { page: "The user undid the move." } }, { id: "u2", text: "Thanks" });
  assert.deepEqual(ask(c), ["The user undid the move."]);
  assert.deepEqual(ask(startTurn(done(c), { id: "u3", text: "Am I on track?" })), []);
  // One made while a change waits goes with the answer to it.
  const waiting = { ...c, notes: { card1: "Logged 3" } };
  assert.deepEqual(ask(continueTurn(waiting)), ["The user undid the move.", "Logged 3"]);
  // A question that failed may not have arrived.
  assert.deepEqual(ask(startTurn(failTurn(c, "Offline"), { id: "u3", text: "Again" })), ["The user undid the move."]);
});

test("a change that was allowed and failed says so in the answer", () => {
  const c = play(asked("Log 3"), [
    ...call("c1", "record_reading", "{}"),
    { type: "TOOL_CALL_RESULT", messageId: "r1", toolCallId: "c1", content: "Your goals kept changing.", metadata: { failed: "Your goals kept changing." } },
    ...call("c2", "get_goal", "{}"),
    { type: "TOOL_CALL_RESULT", messageId: "r2", toolCallId: "c2", content: "ok" },
  ]);
  assert.deepEqual(shownParts(lastTurn(c).parts).map((p) => [p.kind, p.failed]), [["step", "Your goals kept changing."]]);
});

test("a list in a note's preview keeps its items apart", () => {
  const said = (text) => spokenText({ parts: [{ kind: "text", text }] });
  assert.equal(said("Three things:\n- Write the runbook\n- Fix **flaky** tests\n1. Ask Mona?"), "Three things: Write the runbook. Fix flaky tests. Ask Mona?");
});

test("a page link takes the person along once, as it arrives", () => {
  const link = (messageId, go) => ({ type: "ACTIVITY_SNAPSHOT", messageId, activityType: "page", content: { page: "snapshots", go } });
  noteArrival(link("p1", true));
  noteArrival(link("p2", false));
  assert.deepEqual([takeArrival("p1"), takeArrival("p1"), takeArrival("p2"), takeArrival("saved")], [true, false, false, false]);
});
