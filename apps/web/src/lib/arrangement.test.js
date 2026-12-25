import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY, addCard, firstOfAnswer, applyArrangement, arrange, arriveOnPage, carrySuggestion, clearArrangement, describeShowing, getArrangement, isShowing,
  dropMove, piecesElsewhere, revealPage, subscribeDrop, subscribeReveal,
  afterWords, getAnswerPlace, getDrawsNotes, setAnswerPlace, setDrawsNotes, setMovedFrom, setSuggestion, subscribeDrawsNotes,
} from "./arrangement.js";

const arr = (over) => ({ focus: [], pieces: [], keep_cards: false, ...over });
const move = (id, to) => ({ kind: "plan_action", action_id: id, move_to: to });
const card = (id) => ({ id, kind: "view", content: {} });
const keys = (s) => s.pieces.map((p) => p.key);

test("an arrangement replaces goals and app pieces, and earlier cards unless kept", () => {
  let s = addCard(arrange(EMPTY, { turnId: "t1", content: arr({ focus: ["g1"] }) }), { turnId: "t1", part: card("c1") });
  assert.deepEqual(keys(s), ["card:c1"]);
  const next = arr({ focus: ["g2"], pieces: [{ kind: "weekly_trend", goal_id: "g2" }] });
  assert.deepEqual(keys(arrange(s, { turnId: "t2", content: next })), ["trend:g2"]);
  assert.deepEqual(keys(arrange(s, { turnId: "t2", content: { ...next, keep_cards: true } })), ["trend:g2", "card:c1"]);
  assert.deepEqual(arrange(s, { turnId: "t2", content: next }).focus, ["g2"]);
});

test("a card of the same answer stays, whichever came first", () => {
  const s = addCard(EMPTY, { turnId: "t1", part: card("c1") });
  assert.deepEqual(keys(arrange(s, { turnId: "t1", content: arr({ pieces: [move("a1")] }) })), ["plan:a1", "card:c1"]);
});

test("a fourth piece sends the oldest away, but not a used card or a waiting move", () => {
  const add = (s, id) => addCard(s, { turnId: "t", part: card(id) });
  let s = ["c1", "c2", "c3", "c4"].reduce(add, EMPTY);
  assert.deepEqual(keys(s), ["card:c2", "card:c3", "card:c4"]);
  s = add({ ...s, used: ["card:c2"] }, "c5");
  assert.deepEqual(keys(s), ["card:c2", "card:c4", "card:c5"]);
  const m = arrange(EMPTY, { turnId: "t", content: arr({ pieces: [move("a1", "2026-12-03")] }) });
  assert.deepEqual(keys(["c1", "c2", "c3"].reduce(add, m)), ["plan:a1", "card:c2", "card:c3"]);
  const all = { ...["c1", "c2", "c3"].reduce(add, EMPTY), used: ["card:c1", "card:c2", "card:c3"] };
  assert.equal(add(all, "c4").pieces.length, 4);
});

test("each answer's cards take the place of the ones before", () => {
  const first = addCard(arrange(EMPTY, { turnId: "t1", content: arr({ focus: ["g1"], actions: ["a1"], pieces: [{ kind: "weekly_trend", goal_id: "g1" }] }) }), { turnId: "t1", part: card("c1") });
  let s = addCard(first, { turnId: "t2", part: card("c2") });
  assert.deepEqual([s.focus, s.actions, keys(s)], [[], [], ["card:c2"]]);
  s = addCard(s, { turnId: "t2", part: card("c3") });
  assert.deepEqual(keys(s), ["card:c2", "card:c3"]);
  assert.equal(firstOfAnswer(s), "card:c2", "the page goes to the first piece, not the last");
  // One the person typed in, and a move that waits for them, are theirs.
  assert.deepEqual(keys(addCard({ ...first, used: ["card:c1"] }, { turnId: "t2", part: card("c2") })), ["card:c1", "card:c2"]);
  const moving = arrange(EMPTY, { turnId: "t1", content: arr({ pieces: [move("a1", "2026-12-03")] }) });
  const joined = addCard(moving, { turnId: "t2", part: card("c2") });
  assert.deepEqual([keys(joined), firstOfAnswer(joined)], [["plan:a1", "card:c2"], "card:c2"]);
});

test("asked to keep the cards, an answer adds to them", () => {
  const s = addCard(EMPTY, { turnId: "t1", part: card("c1") });
  const kept = arrange(s, { turnId: "t2", content: arr({ keep_cards: true }) });
  assert.deepEqual(keys(kept), ["card:c1"]);
  assert.deepEqual(keys(addCard(kept, { turnId: "t2", part: card("c2") })), ["card:c1", "card:c2"]);
  assert.deepEqual(keys(addCard(kept, { turnId: "t3", part: card("c3") })), ["card:c3"], "only for that answer");
  assert.equal(firstOfAnswer(EMPTY), null);
});

test("a used card outlives a new arrangement", () => {
  const s = { ...addCard(EMPTY, { turnId: "t1", part: card("c1") }), used: ["card:c1"] };
  assert.deepEqual(keys(arrange(s, { turnId: "t2", content: arr({ focus: ["g1"] }) })), ["card:c1"]);
});

test("a move is replaced by another date, dropped by another arrangement, kept by a card", () => {
  const s = arrange(EMPTY, { turnId: "t1", content: arr({ pieces: [move("a1", "2026-12-03")] }) });
  assert.deepEqual(s.suggestion, { actionId: "a1", to: "2026-12-03", from: undefined, status: "waiting" });
  const again = arrange({ ...s, suggestion: { ...s.suggestion, from: "2026-11-26" } }, { turnId: "t2", content: arr({ pieces: [move("a1", "2026-12-10")] }) });
  assert.deepEqual([again.suggestion.to, again.suggestion.from, again.notice], ["2026-12-10", "2026-11-26", null]);
  const other = arrange(s, { turnId: "t2", content: arr({ focus: ["g1"] }) });
  assert.deepEqual([other.suggestion, other.notice], [null, { dropped: "2026-12-03" }]);
  assert.equal(addCard(s, { turnId: "t2", part: card("c1") }).suggestion.to, "2026-12-03");
});

test("only a carried move survives a change of page", () => {
  const start = () => { clearArrangement(); applyArrangement((s) => arrange(s, { turnId: "t", content: arr({ focus: ["g1"], pieces: [move("a1", "2026-12-03")] }) })); };
  start();
  assert.equal(arriveOnPage().to, "2026-12-03");
  assert.equal(isShowing(getArrangement()), false);
  start(); carrySuggestion("/dev/plan");
  assert.equal(arriveOnPage("/dev/plan"), null);
  assert.deepEqual([getArrangement().focus, getArrangement().pieces, getArrangement().suggestion.to], [[], [], "2026-12-03"]);
  assert.equal(arriveOnPage().to, "2026-12-03"); // carried once
});

test("the agent is told what is showing, and that a move isn't saved", () => {
  assert.equal(describeShowing(EMPTY), null);
  const s = arrange(EMPTY, { turnId: "t", content: arr({ focus: ["g1"], pieces: [move("a1", "2026-12-03")] }) });
  const text = describeShowing(s);
  for (const part of ["g1", "a1", "2026-12-03", "not saved"]) assert.ok(text.includes(part), part);
});

test("where a move came from is noted once, and a failed save keeps the move", () => {
  clearArrangement();
  applyArrangement((s) => arrange(s, { turnId: "t", content: arr({ pieces: [move("a1", "2026-12-03")] }) }));
  setMovedFrom("2026-11-26");
  setMovedFrom("2026-12-01");
  assert.equal(getArrangement().suggestion.from, "2026-11-26");
  setSuggestion({ status: "failed" });
  assert.deepEqual(getArrangement().suggestion, { actionId: "a1", to: "2026-12-03", from: "2026-11-26", status: "failed" });
  setSuggestion(null);
  assert.deepEqual([getArrangement().suggestion, getArrangement().pieces.length], [null, 1]);
});

test("a move that is being saved is not reported as dropped", () => {
  const s = arrange(EMPTY, { turnId: "t", content: arr({ pieces: [move("a1", "2026-12-03")] }) });
  const saving = { ...s, suggestion: { ...s.suggestion, status: "saving" } };
  assert.equal(arrange(saving, { turnId: "t2", content: arr({ focus: ["g1"] }) }).notice, null);
  clearArrangement();
  applyArrangement(() => saving);
  assert.equal(arriveOnPage(), null);
});

test("a move carried to Plan is dropped, and said so, when the person ends up elsewhere", () => {
  clearArrangement();
  applyArrangement((s) => arrange(s, { turnId: "t", content: arr({ pieces: [move("a1", "2026-12-03")] }) }));
  carrySuggestion("/dev/plan");
  assert.equal(arriveOnPage("/dev/evidence").to, "2026-12-03");
  assert.equal(isShowing(getArrangement()), false);
});

test("showing the page underneath keeps a waiting move only when asked to, and tells the shell what was dropped", () => {
  const told = [];
  const off = subscribeReveal((dropped) => told.push(dropped?.to ?? null));
  const start = () => { clearArrangement(); applyArrangement((s) => arrange(s, { turnId: "t", content: arr({ focus: ["g1"], pieces: [move("a1", "2026-12-03")] }) })); };
  start(); revealPage({ keepMove: true });
  assert.deepEqual([getArrangement().focus, getArrangement().pieces, getArrangement().suggestion.to], [[], [], "2026-12-03"]);
  start(); revealPage();
  assert.equal(isShowing(getArrangement()), false);
  start(); setSuggestion({ status: "saving" }); revealPage();
  assert.deepEqual(told, [null, "2026-12-03", null]);
  off();
});

test("named actions show, and become pieces where there is no timeline", () => {
  const s = arrange(EMPTY, { turnId: "t", content: arr({ actions: ["a1", "a2", "a2", "a3", "a4"], pieces: [move("a2")] }) });
  assert.deepEqual(s.actions, ["a1", "a2", "a3", "a4"]);
  assert.equal(isShowing(arrange(EMPTY, { turnId: "t", content: arr({ actions: ["a1"] }) })), true);
  assert.deepEqual(piecesElsewhere(s).map((p) => p.key), ["plan:a2", "plan:a1", "plan:a3"]);
  const withCard = addCard(s, { turnId: "t", part: card("c1") });
  assert.deepEqual(piecesElsewhere(withCard).map((p) => p.key), ["plan:a2", "plan:a1", "card:c1"]);
  assert.match(describeShowing(s), /a1, a2, a3, a4/);
});

test("an arrangement from before actions existed still works", () => {
  assert.deepEqual(arrange(EMPTY, { turnId: "t", content: arr({ focus: ["g1"] }) }).actions, []);
});

test("a dropped move is told once, and never while it is being saved", () => {
  const told = [];
  const off = subscribeDrop((m) => told.push(m.to));
  clearArrangement();
  applyArrangement((s) => arrange(s, { turnId: "t", content: arr({ pieces: [move("a1", "2026-12-03")] }) }));
  setSuggestion({ status: "saving" }); dropMove();
  assert.equal(getArrangement().suggestion.status, "saving");
  setSuggestion({ status: "waiting" }); dropMove(); dropMove();
  assert.deepEqual([told, getArrangement().suggestion, getArrangement().pieces.length], [["2026-12-03"], null, 1]);
  off();
});

test("a page says once that it draws the notes", () => {
  let told = 0;
  const stop = subscribeDrawsNotes(() => told++);
  [true, true, false].forEach(setDrawsNotes);
  stop();
  assert.deepEqual([told, getDrawsNotes()], [2, false]);
});

test("a page with a place for the answer draws the notes, whichever container goes last", () => {
  let told = 0;
  const stop = subscribeDrawsNotes(() => told++);
  const [loading, loaded] = [{}, {}];
  const dropLoading = setAnswerPlace(loading);
  const dropLoaded = setAnswerPlace(loaded);
  dropLoading();
  assert.equal(getAnswerPlace(), loaded);
  assert.equal(getDrawsNotes(), true);
  dropLoaded();
  stop();
  assert.deepEqual([getAnswerPlace(), getDrawsNotes(), told], [null, false, 3]);
});

test("an answer in words only gives the page back, but not a used card or a waiting move", () => {
  const s = addCard(arrange(EMPTY, { turnId: "t1", content: arr({ focus: ["g1"] }) }), { turnId: "t1", part: card("c1") });
  assert.equal(isShowing(afterWords(s)), false);
  const used = { ...s, used: ["card:c1"] };
  assert.equal(afterWords(used), used);
  const moving = arrange(EMPTY, { turnId: "t1", content: arr({ pieces: [move("a1", "2026-12-30")] }) });
  assert.equal(afterWords(moving), moving);
});
