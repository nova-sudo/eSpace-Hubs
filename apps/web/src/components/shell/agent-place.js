/** Where the agent's logo stands and what it is doing, as plain decisions. */

/**
 * "center" of the window on the hub's home, "corner" (bottom left) elsewhere.
 * On the home it also steps aside for something to read: a page scrolled away
 * from under it, or a conversation, in the dock or on the page itself.
 * While the agent has something on the page it stands in its dock ("dock"),
 * so it is never over what it shows.
 */
export function logoPlace({ onHome, scrolled = false, talking = false, reading = false, showing = false }) {
  if (showing) return "dock";
  return onHome && !scrolled && !(talking && reading) ? "center" : "corner";
}

/**
 * Where the agent's goals and pieces go: the "page" when it rearranges itself,
 * else a "layer" over it, else (on a phone) the "dock". A page that is the
 * conversation shows them in it.
 */
export function piecesPlace({ pieces, onPage, canRearrange, wide }) {
  if (!pieces || onPage) return null;
  if (canRearrange) return "page";
  return wide ? "layer" : "dock";
}

/** What Esc does next: give the page back, then close the dock. */
export function escapeStep({ open, showing }) {
  if (showing) return "restore";
  return open ? "close" : null;
}

/** The microphone wins over the work behind it, and work over a failed page. */
export function logoState({ page, running, listening }) {
  if (listening) return "hear";
  if (running || page === "loading") return "work";
  return page === "error" ? "error" : "rest";
}

/**
 * What the dock's Keep can do with the waiting move, or null without one.
 * `ready` once the plan it moves in was read, unless the page says why it
 * can't be saved now (`blocked`, a line for the person).
 */
export function keepState(suggestion, blocked) {
  if (!suggestion) return null;
  return { ready: suggestion.from !== undefined && !blocked, saving: suggestion.status === "saving", line: blocked };
}

/** What the dock was last opened for: a question, or the agent waiting for a yes or no. */
export const dockMoment = (turn) => `${turn?.id ?? ""}${turn?.status === "waiting" ? " waiting" : ""}`;

/**
 * Whether the dock is only a small bar, because the person went on to use the
 * page under it. `tuckedAt` is the moment they did (dockMoment), or null: a
 * new moment opens the dock again.
 */
export const isTucked = ({ showing, listening = false, tuckedAt, now }) => showing && !listening && tuckedAt === now;

/**
 * Whether the person scrolled, from what a scroller was (`{ top, height }`, or
 * undefined when it wasn't seen yet) and is now. A page that changes size as an
 * answer settles on it scrolls too, and that says nothing about the person.
 */
export const scrolledByHand = (was, now) => Boolean(was) && was.height === now.height && was.top !== now.top;
