"use client";

/**
 * How the timeline moves when the agent's answer folds it: the cards slide to
 * their new places and the page goes to what the answer is about. When the
 * answer is put back, the page returns to where it was read.
 *
 * It scrolls for a new answer or a new suggested date only. Undo, Keep, a tick
 * and a plan that was read again leave the page where it is.
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import { subscribeArrangement } from "@/lib/arrangement";
import { measureCards, travelCards } from "@/lib/travel";

export const ACTION = "data-plan-action";

const px = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;

/**
 * Bring `el` under the header, or to the middle of the room above the agent's
 * dock. From its place in the layout, since a card that is flying in is
 * somewhere else on the screen.
 */
function scrollTo(el, middle = false) {
  if (!el) return;
  let top = 0;
  for (let at = el; at; at = at.offsetParent) top += at.offsetTop;
  // Notes in a strip lie over the top of the page.
  const header = px("--header-height") + px("--notes-top");
  const room = window.innerHeight - header - px("--dock-space");
  window.scrollTo(0, top - header - (middle ? Math.max(16, (room - el.offsetHeight) / 2) : 16));
}

/**
 * @param root    ref of the element around the answer and the timeline
 * @param target  "move", "answer", an action's id, or null (answerTarget)
 * @param answer  names what is showing, "" when nothing is
 * @param move    the suggested move, or null
 */
export function useArrangedTimeline(root, { target, answer, move }) {
  const read = useRef(null);
  const from = useRef(null);
  const seen = useRef({ answer: "", moveTo: null });
  const moveTo = move ? `${move.actionId} ${move.to}` : null;

  // The store tells its listeners before React draws the change.
  useEffect(
    () =>
      subscribeArrangement(() => {
        if (root.current) from.current = measureCards(root.current, ACTION);
      }),
    [root],
  );

  useEffect(() => {
    if (answer) return undefined;
    const look = () => {
      read.current = window.scrollY;
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, [answer]);

  const go = () => {
    if (!target || !root.current) return;
    if (target === "answer") scrollTo(root.current);
    else scrollTo(root.current.querySelector(`[${ACTION}="${CSS.escape(target === "move" ? move.actionId : target)}"]`), true);
  };

  // Before the slide is measured, so cards start from where they were seen.
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = { answer, moveTo };
    if (before.answer && !answer) {
      // The answer stayed behind on the page the person came from, and its move came along.
      if (moveTo) go();
      else if (read.current !== null) window.scrollTo(0, read.current);
      return;
    }
    if ((answer && answer !== before.answer) || (moveTo && moveTo !== before.moveTo)) go();
  });

  // Brought here by "Open in Plan": the router scrolls a new page to its top first.
  useEffect(() => {
    go();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  useLayoutEffect(() => {
    if (!from.current || !root.current) return;
    travelCards(root.current, ACTION, from.current);
    from.current = null;
  });
}
