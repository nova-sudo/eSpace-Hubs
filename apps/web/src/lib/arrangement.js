/**
 * What the agent has put on the page: the goals it brought forward, the plan
 * actions its answer is about, the pieces beside them, and a move that waits for the person's Keep or Undo.
 * One per tab, never saved: a reload shows the plain page. It holds ids, so
 * whoever draws it reads the current data, and it knows no feature.
 *
 * Pieces are the app's own (`plan_action`, `weekly_trend`) or a card from the
 * conversation. Cards always come after the app's pieces and keep their
 * order, because a card's frame loses what was typed in it when it moves.
 */

/** More than this and the oldest gives way. */
const MAX_PIECES = 3;

/**
 * `turnId`: the answer that put it there. `keepsFrom`: the answer that was
 * asked to keep what earlier ones had put there.
 * `suggestion.from`: undefined until the plan was read, null when the action had no date.
 */
export const EMPTY = { turnId: null, keepsFrom: null, focus: [], actions: [], pieces: [], suggestion: null, notice: null, used: [] };

function appPiece(p, turnId) {
  return p.kind === "plan_action"
    ? { key: `plan:${p.action_id}`, kind: p.kind, turnId, actionId: p.action_id }
    : { key: `trend:${p.goal_id}`, kind: p.kind, turnId, goalId: p.goal_id, markWeek: p.mark_week ?? null };
}

const byKey = (pieces) => [...new Map(pieces.map((p) => [p.key, p])).values()];

/** Drops the oldest pieces that may go until the rest fit. */
function fit(pieces, stays) {
  let over = pieces.length - MAX_PIECES;
  return pieces.filter((p) => over <= 0 || stays(p) || over-- <= 0);
}

/**
 * The agent rearranged the page. Its goals and app pieces replace what was
 * there. Cards from earlier answers go too, unless it asked to keep them or
 * the person has used them.
 */
export function arrange(state, { turnId, content }) {
  const actions = content.actions ?? [];
  // Only asked to keep what is there: nothing moves, and what this answer brings joins it.
  if (content.keep_cards && content.focus.length + actions.length + content.pieces.length === 0) return { ...state, keepsFrom: turnId };
  const own = byKey(content.pieces.map((p) => appPiece(p, turnId)));
  const cards = state.pieces.filter(
    (p) => p.kind === "card" && (content.keep_cards || p.turnId === turnId || state.used.includes(p.key)),
  );
  const moving = content.pieces.find((p) => p.kind === "plan_action" && p.move_to);
  const old = state.suggestion;
  const sameAction = Boolean(moving && old?.actionId === moving.action_id);
  return {
    ...state,
    turnId,
    keepsFrom: content.keep_cards ? turnId : null,
    focus: [...new Set(content.focus)],
    actions: [...new Set(actions)],
    pieces: fit([...own, ...cards], (p) => p.kind !== "card" || state.used.includes(p.key)),
    suggestion: moving
      ? { actionId: moving.action_id, to: moving.move_to, from: sameAction ? old.from : undefined, status: "waiting" }
      : null,
    // One being saved may well be saved, so nothing is said about it here.
    notice: old && !sameAction && old.status !== "saving" ? { dropped: old.to } : null,
  };
}

/**
 * An answer brought a card. The first thing an answer brings takes the place
 * of what earlier ones showed; only a card the person has used and a move that
 * waits for them stay. What the same answer brings after that joins it.
 */
export function addCard(before, { turnId, part }) {
  const card = { key: `card:${part.id}`, kind: "card", turnId, part };
  const waiting = before.suggestion && `plan:${before.suggestion.actionId}`;
  const joins = before.turnId === turnId || before.keepsFrom === turnId;
  const state = joins
    ? before
    : { ...before, focus: [], actions: [], pieces: before.pieces.filter((p) => p.key === waiting || before.used.includes(p.key)) };
  if (state.pieces.some((p) => p.key === card.key)) {
    return { ...state, pieces: state.pieces.map((p) => (p.key === card.key ? card : p)) };
  }
  return {
    ...state,
    turnId,
    pieces: fit([...state.pieces, card], (p) => p.key === card.key || p.key === waiting || state.used.includes(p.key)),
  };
}

/** A card's content was changed on the page itself, and it stays where it is. */
export const editPiece = (state, old, next) =>
  state.pieces.some((p) => p.part?.content === old)
    ? { ...state, pieces: state.pieces.map((p) => (p.part?.content === old ? { ...p, part: { ...p.part, content: next } } : p)) }
    : state;

export const hasPieces = (state) => state.focus.length > 0 || state.actions.length > 0 || state.pieces.length > 0;
export const isShowing = (state) => hasPieces(state) || Boolean(state.suggestion);

/**
 * The pieces for a page without the plan's timeline: the named actions join as
 * plan pieces while there is room. Before the cards, which must not move.
 */
export function piecesElsewhere({ turnId, actions, pieces }) {
  const has = new Set(pieces.map((p) => p.key));
  const more = actions
    .map((actionId) => ({ key: `plan:${actionId}`, kind: "plan_action", turnId, actionId }))
    .filter((p) => !has.has(p.key))
    .slice(0, Math.max(0, MAX_PIECES - pieces.length));
  if (more.length === 0) return pieces;
  return [...pieces.filter((p) => p.kind !== "card"), ...more, ...pieces.filter((p) => p.kind === "card")];
}

/** Parts of a composed view that need the page's whole width to be read. */
const WIDE = new Set(["board", "grid", "goal_board", "goal_year", "goal_weights", "review_waits", "team_grid", "deliverables"]);

/** A view laid out side by side, or with such a part, takes the width the page has. */
export const isWide = (piece) =>
  Boolean(piece.part?.kind === "view" && piece.part.content?.blocks?.some((b) => WIDE.has(b.type) || (b.width && b.width !== "full")));

/** The key of the first piece the newest answer brought: what the page scrolls to. Null when it brought none. */
export const firstOfAnswer = (state) => piecesElsewhere(state).find((p) => p.turnId === state.turnId)?.key ?? null;

/**
 * An answer that was only words has nothing for the page, so what an earlier
 * one put there goes. A card the person has used, or a move waiting for them, stays.
 */
export function afterWords(state) {
  const used = state.pieces.some((p) => state.used.includes(p.key));
  return used || state.suggestion || !hasPieces(state) ? state : { ...EMPTY, notice: state.notice };
}

/** What the agent is told is on the page, or null. */
export function describeShowing(state) {
  if (!isShowing(state)) return null;
  const lines = [];
  if (state.focus.length) lines.push(`Goals in focus: ${state.focus.join(", ")}.`);
  if (state.actions.length) lines.push(`Plan actions brought forward: ${state.actions.join(", ")}.`);
  for (const p of state.pieces) {
    if (p.kind === "plan_action") lines.push(`Plan action ${p.actionId}.`);
    else if (p.kind === "weekly_trend") lines.push(`Weekly trend of goal ${p.goalId}${p.markWeek ? `, week ${p.markWeek} marked` : ""}.`);
    else lines.push(`A card${p.part.content?.title ? `: ${p.part.content.title}` : ""}.`);
  }
  if (state.suggestion) {
    lines.push(`Moving action ${state.suggestion.actionId} to ${state.suggestion.to} is suggested and not saved: it waits for the user's Keep or Undo, beside the message box.`);
  }
  return lines.join(" ");
}

let state = EMPTY;
let carried = null;
const listeners = new Set();

export const getArrangement = () => state;

export function subscribeArrangement(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function applyArrangement(change) {
  const next = change(state);
  if (next === state) return;
  state = next;
  listeners.forEach((l) => l());
}

/** The person clicked or typed in it, so no later answer takes it away. */
export const markUsed = (key) => applyArrangement((s) => (s.used.includes(key) ? s : { ...s, used: [...s.used, key] }));

/** The date the suggested action has today, noted by whoever read the plan first. */
export const setMovedFrom = (day) =>
  applyArrangement((s) => (s.suggestion && s.suggestion.from === undefined ? { ...s, suggestion: { ...s.suggestion, from: day } } : s));

/** Change the waiting move, or drop it with null. */
export const setSuggestion = (patch) =>
  applyArrangement((s) => (s.suggestion ? { ...s, suggestion: patch && { ...s.suggestion, ...patch } } : s));

const dropListeners = new Set();

/** The shell says what became of a move the page itself dropped: `listener(move)`. */
export function subscribeDrop(listener) {
  dropListeners.add(listener);
  return () => dropListeners.delete(listener);
}

/** The person did something that overtakes the waiting move. One being saved may well be saved. */
export function dropMove() {
  const { suggestion } = state;
  if (!suggestion || suggestion.status === "saving") return;
  setSuggestion(null);
  dropListeners.forEach((l) => l(suggestion));
}

export const clearNotice = () => applyArrangement((s) => (s.notice ? { ...s, notice: null } : s));

export function clearArrangement() {
  carried = null;
  applyArrangement(() => EMPTY);
}

/** The waiting move goes along to `path` ("Open in Plan"), and nowhere else. */
export function carrySuggestion(path) {
  carried = state.suggestion ? path : null;
}

const toldAsDropped = (suggestion) => (suggestion?.status === "saving" ? null : suggestion);

/** The page is now `path`. Returns the move that was dropped by it, or null. */
export function arriveOnPage(path) {
  const { suggestion } = state;
  const keep = suggestion && carried === path;
  clearArrangement();
  if (keep) applyArrangement(() => ({ ...EMPTY, suggestion }));
  return keep ? null : toldAsDropped(suggestion);
}

const revealListeners = new Set();

/** The shell closes the dock and says what was dropped: `listener(move | null)`. */
export function subscribeReveal(listener) {
  revealListeners.add(listener);
  return () => revealListeners.delete(listener);
}

/** The person asked for the page underneath: all goals, or a link to the page they are already on. */
export function revealPage({ keepMove = false } = {}) {
  const { suggestion } = state;
  clearArrangement();
  if (keepMove && suggestion) applyArrangement(() => ({ ...EMPTY, suggestion }));
  const dropped = keepMove ? null : toldAsDropped(suggestion);
  revealListeners.forEach((l) => l(dropped));
}

if (typeof window !== "undefined") {
  window.addEventListener("auth:user-storage-cleared", clearArrangement);
}

/* ── Who draws it ─────────────────────────────────────────────────────── */

let rearranges = false;
const rearrangeListeners = new Set();

/** Home and Plan say they rearrange themselves; other pages get the pieces on top (setAnswerPlace). */
export function setCanRearrange(on) {
  if (on === rearranges) return;
  rearranges = on;
  rearrangeListeners.forEach((l) => l());
}

export const getCanRearrange = () => rearranges;

export function subscribeCanRearrange(listener) {
  rearrangeListeners.add(listener);
  return () => rearrangeListeners.delete(listener);
}

let drawsNotes = false;
/** The element at the top of the page where the shell draws the notes and the pieces, or null. */
let place = null;
const notesListeners = new Set();

/**
 * PageContainer gives the answer its place. Returns how to take it back. A
 * page that swaps its container (loading, then loaded) has two for a moment.
 */
export function setAnswerPlace(el) {
  place = el;
  notesListeners.forEach((l) => l());
  return () => {
    if (place !== el) return;
    place = null;
    notesListeners.forEach((l) => l());
  };
}

export const getAnswerPlace = () => place;

/** Home says it draws the questions and their replies itself, as notes. */
export function setDrawsNotes(on) {
  if (on === drawsNotes) return;
  drawsNotes = on;
  notesListeners.forEach((l) => l());
}

/** The replies are notes on the page on screen: its own, or in the place it gives the shell. */
export const getDrawsNotes = () => drawsNotes || place !== null;

export function subscribeDrawsNotes(listener) {
  notesListeners.add(listener);
  return () => notesListeners.delete(listener);
}

/**
 * The person put the notes away to see the page. A page that draws them itself
 * (Home) leaves them out; elsewhere the shell shows a tab instead.
 */
let notesAway = true;

export function setNotesAway(on) {
  if (on === notesAway) return;
  notesAway = on;
  notesListeners.forEach((l) => l());
}

export const getNotesAway = () => notesAway;

/** Why the page can't have a move saved right now, as a line for the person, or null. */
let keepBlocked = null;
const keepBlockedListeners = new Set();

export function setKeepBlocked(line) {
  if (line === keepBlocked) return;
  keepBlocked = line;
  keepBlockedListeners.forEach((l) => l());
}

export const getKeepBlocked = () => keepBlocked;

export function subscribeKeepBlocked(listener) {
  keepBlockedListeners.add(listener);
  return () => keepBlockedListeners.delete(listener);
}

/**
 * The component that draws a piece. The shell sets it, since it is the one
 * place that may know every feature with a piece; a page only asks for it.
 */
let renderer = null;
export const setPieceRenderer = (Component) => {
  renderer = Component;
};
export const getPieceRenderer = () => renderer;

/** The component that draws the notes: `<Notes stage min column onRoom />`, set by the shell for the same reason. */
let notesRenderer = null;
export const setNotesRenderer = (Component) => {
  notesRenderer = Component;
};
export const getNotesRenderer = () => notesRenderer;

/** What opens the views pinned to Home: `<Pins />`, or null while there are none. Also the shell's to give. */
let pinsRenderer = null;
export const setPinsRenderer = (Component) => {
  pinsRenderer = Component;
};
export const getPinsRenderer = () => pinsRenderer;
