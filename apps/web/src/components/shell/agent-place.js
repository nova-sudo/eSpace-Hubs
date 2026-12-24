/** Where the agent's logo stands and what it is doing, as plain decisions. */

/**
 * "center" of the window on the hub's home, "corner" (bottom left) elsewhere.
 * On the home it also steps aside for something to read: a page scrolled away
 * from under it, or a conversation, in the dock or on the page itself.
 */
export function logoPlace({ onHome, scrolled = false, talking = false, reading = false }) {
  return onHome && !scrolled && !(talking && reading) ? "center" : "corner";
}

/** The microphone wins over the work behind it, and work over a failed page. */
export function logoState({ page, running, listening }) {
  if (listening) return "hear";
  if (running || page === "loading") return "work";
  return page === "error" ? "error" : "rest";
}
