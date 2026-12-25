"use client";

import { useLayoutEffect, useRef } from "react";
import { measureCards, travelCards } from "@/lib/travel";

const CARD = "data-goal-row";
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
    memory.current = measureCards(root, CARD);
    if (!from || reduced()) return;
    travelCards(root, CARD, from);
    for (const el of root.querySelectorAll("[data-objective]")) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, id: "travel" });
  }, [memory, key]);
  // Last look before it goes: the cards may have scrolled since.
  useLayoutEffect(() => {
    const root = ref.current;
    return () => {
      if (root) memory.current = measureCards(root, CARD);
    };
  }, [memory]);
  return ref;
}
