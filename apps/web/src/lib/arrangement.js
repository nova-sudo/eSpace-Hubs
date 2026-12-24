/**
 * What the agent has put on the page: the goals it brought forward, the
 * pieces beside them, and a move that waits for the person's Keep or Undo.
 * One per tab, never saved: a reload shows the plain page. It holds ids, so
 * whoever draws it reads the current data, and it knows no feature.
 *
 * Pieces are the app's own (`plan_action`, `weekly_trend`) or a card from the
 * conversation. Cards always come after the app's pieces and keep their
 * order, because a card's frame loses what was typed in it when it moves.
 */

/** More than this and the oldest gives way. */
const MAX_PIECES = 3;

/** `suggestion.from`: undefined until the plan was read, null when the action had no date. */
export const EMPTY = { focus: [], pieces: [], suggestion: null, notice: null, used: [] };

function appPiece(p) {
  return p.kind === "plan_action"
    ? { key: `plan:${p.action_id}`, kind: p.kind, actionId: p.action_id }
    : { key: `trend:${p.goal_id}`, kind: p.kind, goalId: p.goal_id, markWeek: p.mark_week ?? null };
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
  const own = byKey(content.pieces.map(appPiece));
  const cards = state.pieces.filter(
    (p) => p.kind === "card" && (content.keep_cards || p.turnId === turnId || state.used.includes(p.key)),
  );
  const moving = content.pieces.find((p) => p.kind === "plan_action" && p.move_to);
  const old = state.suggestion;
  const sameAction = Boolean(moving && old?.actionId === moving.action_id);
  return {
    ...state,
    focus: [...new Set(content.focus)],
    pieces: fit([...own, ...cards], (p) => p.kind !== "card" || state.used.includes(p.key)),
    suggestion: moving
      ? { actionId: moving.action_id, to: moving.move_to, from: sameAction ? old.from : undefined, status: "waiting" }
      : null,
    // One being saved may well be saved, so nothing is said about it here.
    notice: old && !sameAction && old.status !== "saving" ? { dropped: old.to } : null,
  };
}

/** An answer brought a card: it joins what is showing. */
export function addCard(state, { turnId, part }) {
  const card = { key: `card:${part.id}`, kind: "card", turnId, part };
  if (state.pieces.some((p) => p.key === card.key)) {
    return { ...state, pieces: state.pieces.map((p) => (p.key === card.key ? card : p)) };
  }
  const waiting = state.suggestion && `plan:${state.suggestion.actionId}`;
  return {
    ...state,
    pieces: fit([...state.pieces, card], (p) => p.key === card.key || p.key === waiting || state.used.includes(p.key)),
  };
}

export const hasPieces = (state) => state.focus.length > 0 || state.pieces.length > 0;
export const isShowing = (state) => hasPieces(state) || Boolean(state.suggestion);

/** What the agent is told is on the page, or null. */
export function describeShowing(state) {
  if (!isShowing(state)) return null;
  const lines = [];
  if (state.focus.length) lines.push(`Goals in focus: ${state.focus.join(", ")}.`);
  for (const p of state.pieces) {
    if (p.kind === "plan_action") lines.push(`Plan action ${p.actionId}.`);
    else if (p.kind === "weekly_trend") lines.push(`Weekly trend of goal ${p.goalId}${p.markWeek ? `, week ${p.markWeek} marked` : ""}.`);
    else lines.push(`A card${p.part.content?.title ? `: ${p.part.content.title}` : ""}.`);
  }
  if (state.suggestion) {
    lines.push(`Moving action ${state.suggestion.actionId} to ${state.suggestion.to} is suggested and not saved: it waits for the user's Keep or Undo.`);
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

/** Home says it can give the pieces a place; other pages get a layer over them. */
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

/**
 * The component that draws a piece. The shell sets it, since it is the one
 * place that may know every feature with a piece; a page only asks for it.
 */
let renderer = null;
export const setPieceRenderer = (Component) => {
  renderer = Component;
};
export const getPieceRenderer = () => renderer;
