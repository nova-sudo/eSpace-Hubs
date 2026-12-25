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
