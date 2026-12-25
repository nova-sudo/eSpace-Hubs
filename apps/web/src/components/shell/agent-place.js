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
 * else on "top" of its content, else (a page without PageContainer) the "dock".
 * A page that is the conversation shows them in it.
 */
export function piecesPlace({ pieces, onPage, canRearrange, hasPlace }) {
  if (!pieces || onPage) return null;
  if (canRearrange) return "page";
  return hasPlace ? "top" : "dock";
}

/** Whether the dock stays, with the logo in it: something is on the page, or the notes are. */
export const dockHas = ({ showing, notes }) => showing || notes;

/** What Esc does next: give the page back, then close the dock, or tuck it beside notes. */
export function escapeStep({ open, showing, notes = false }) {
  if (showing) return "restore";
  if (notes) return "tuck";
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

/** What the dock was last opened for: a question, or the agent waiting for a yes or no, unless a note asks for that. */
export const dockMoment = (turn, notes = false) => `${turn?.id ?? ""}${turn?.status === "waiting" && !notes ? " waiting" : ""}`;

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

/** Once the moment has passed the dock isn't tucked again when it comes back, as after a yes or no. */
export const stillTucked = (tuckedAt, now) => (tuckedAt === now ? tuckedAt : null);

/**
 * Whether the person is writing, so a scroll must not take the field away. On
 * touch the focus alone says so: the keyboard coming up scrolls the page.
 */
export const writing = ({ focused, draft, touch }) => focused && (touch || draft.trim() !== "");

/**
 * Whether the dock folds without being asked: on a small window it would lie
 * over the answer that just came in. `was` and `status` are the turn's.
 */
export const foldsByItself = ({ was, status, small, drafting }) => small && !drafting && was === "running" && (status === "done" || status === "error");

const BAR_LABELS = { running: "Working…", waiting: "Needs your answer", error: "Something went wrong" };

/** What the tucked bar's button says about the exchange behind it. Beside notes there is only the input. */
export const barLabel = (turn, notes = false) => (turn && !notes ? (BAR_LABELS[turn.status] ?? "Show answer") : "Ask");
