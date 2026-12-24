/**
 * Which periods stand open on the goal page, and in what order. Pure.
 *
 * Everything owed is open, oldest first. A form writes as it is typed, so a
 * period stops being "owed" at the first keystroke: once shown it is KEPT
 * until the person saves or closes it, or it would vanish under their hands.
 */

/** Forms mounted at once before "Show more": each one is a full real form. */
export const STACK_PAGE = 6;

/** `kept` with every owed key added; the same Set when nothing is new. */
export function keepOwed(kept, windows) {
  const fresh = (windows || []).filter((w) => w.state === "owed" && !kept.has(w.key));
  return fresh.length === 0 ? kept : new Set([...kept, ...fresh.map((w) => w.key)]);
}

/**
 * The open periods in cycle order, each with its position in the cycle (which
 * is what selects a plan period's content). The current window never appears:
 * the goal's own widget fills that one.
 */
export function openPeriods(windows, kept, currentIndex = -1) {
  return (windows || [])
    .map((window, index) => ({ window, index }))
    .filter(({ window, index }) => index !== currentIndex && window.state !== "future" && kept.has(window.key));
}

/** A short label for a period card's top line. */
export function periodStateLabel(state) {
  if (state === "owed") return "To fill";
  if (state === "settled") return "Nothing to report";
  if (state === "before") return "Before this tracker";
  return "Logged entry";
}
