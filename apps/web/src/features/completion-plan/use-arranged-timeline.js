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

  // Before the slide is measured, so cards start from where they were seen.
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = { answer, moveTo };
    if (before.answer && !answer) {
      if (!moveTo && read.current !== null) window.scrollTo(0, read.current);
      return;
    }
    const news = (answer && answer !== before.answer) || (moveTo && moveTo !== before.moveTo);
    if (!news || !target || !root.current) return;
    if (target === "answer") root.current.scrollIntoView({ block: "start" });
    else root.current.querySelector(`[${ACTION}="${CSS.escape(target === "move" ? move.actionId : target)}"]`)?.scrollIntoView({ block: "center" });
  });

  useLayoutEffect(() => {
    if (!from.current || !root.current) return;
    travelCards(root.current, ACTION, from.current);
    from.current = null;
  });
}
