/**
 * What is going on in the agent's box, as one word. It picks the box's colour
 * (globals.css `.agent-box[data-tone]`), its words and its buttons.
 */

/** How long "Saved" stays, in ms. */
export const SAVED_MS = 3000;

/**
 * `mode` is the kind of message being written ("ask", "log", "ready"), and
 * `status` the latest answer's. Something half typed is never replaced by news.
 */
export function boxTone({ listening = false, status = null, suggestion = false, saved = false, drafting = false, open = false, mode = "ask" }) {
  if (listening) return "hear";
  if (status === "running") return "work";
  if (open && drafting) return mode;
  if (suggestion || status === "waiting") return "yes";
  if (saved) return "saved";
  if (status === "error") return "fail";
  return open ? mode : "rest";
}

const AT_REST = { hear: "Listening", work: "Working…", yes: "Your answer", saved: "Saved", fail: "Try again" };

/** The words in the box at rest. */
export const restLabel = (tone) => AT_REST[tone] ?? "Ask or log";

/**
 * The one change the box can ask about itself, or null: several, or one that
 * removes something, have to be read in full first, on their note.
 */
export function quickAnswer(turn) {
  if (turn?.status !== "waiting" || turn.interrupts.length !== 1) return null;
  const { approval } = turn.interrupts[0].metadata;
  return approval.destructive ? null : approval.title;
}

/** Whether the answer that just ended saved an entry. */
export const savedEntry = (turn) => turn?.status === "done" && turn.parts.some((p) => p.undo && !p.undo.done);
