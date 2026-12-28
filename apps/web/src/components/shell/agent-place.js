/** Where the agent's logo stands and what it is doing, as plain decisions. */

/**
 * "center" of the window on the hub's home, in the "bar" elsewhere. On the home
 * it also goes there while the box is open, for a page scrolled away from under
 * it, and for a conversation on the page itself (`reading`).
 */
export const logoPlace = ({ onHome, scrolled = false, open = false, reading = false }) => (onHome && !scrolled && !open && !reading ? "center" : "bar");

/**
 * How much of the bar the agent's box takes: "shut" while the logo is on the
 * map, "open" while it is used, else at "rest". A date that waits for Keep
 * stays in the box though the person went on to use the page.
 */
export function boxSize({ place, open, tucked, suggestion }) {
  if (place === "center") return "shut";
  return open && (!tucked || suggestion) ? "open" : "rest";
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

/**
 * What a press on the logo does. It is a switch between the chat and the map
 * on a hub that has one: "talk" opens the box with its notes, "map" puts both
 * away and goes Home from another page. A box at rest is opened first. Where
 * there is no map it closes a box that has nothing to show.
 */
export function logoPress({ open, tucked, stays, onPage, hasMap }) {
  if (!open || tucked || onPage) return "talk";
  if (hasMap) return "map";
  return stays ? "talk" : "close";
}

/** Whether the dock stays open: something is on the page, or the notes are. */
export const dockHas = ({ showing, notes }) => showing || notes;

/** What Esc does next: give the page back, then close the dock, or tuck it beside notes. */
export function escapeStep({ open, showing, notes = false }) {
  if (showing) return "restore";
  if (notes) return "tuck";
  return open ? "close" : null;
}

/** The microphone wins over the work behind it, and work over a failed page. */
export function logoState({ page, running, listening, waiting = false }) {
  if (listening) return "hear";
  if (running || page === "loading") return "work";
  if (waiting) return "ask";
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
 * Whether the box is at rest though something is showing, because the person went on to use the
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
