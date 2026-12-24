"use client";

import { useLayoutEffect, useRef } from "react";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function measure(root) {
  const out = new Map();
  for (const el of root.querySelectorAll("[data-goal-row]")) out.set(el.dataset.goalRow, el.getBoundingClientRect());
  return out;
}

/**
 * Goal cards travel from where they last stood to where they stand now, when
 * the map gives way to an arrangement, back, or one arrangement to the next.
 * `memory` is a ref shared by both sides; `key` changes when cards have moved.
 */
export function useTravel(memory, key) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const from = memory.current;
    const now = measure(root);
    memory.current = now;
    if (!from || reduced()) return;
    for (const el of root.querySelectorAll("[data-goal-row]")) {
      const a = from.get(el.dataset.goalRow);
      const b = now.get(el.dataset.goalRow);
      const timing = { duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)", id: "travel" };
      if (!a || !b?.width || !b.height) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], timing);
        continue;
      }
      el.animate(
        [
          { transformOrigin: "0 0", transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})` },
          { transformOrigin: "0 0", transform: "none" },
        ],
        timing,
      );
    }
    for (const el of root.querySelectorAll("[data-objective]")) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, id: "travel" });
  }, [memory, key]);
  // Last look before it goes: the cards may have scrolled since.
  useLayoutEffect(() => {
    const root = ref.current;
    return () => {
      if (root) memory.current = measure(root);
    };
  }, [memory]);
  return ref;
}
