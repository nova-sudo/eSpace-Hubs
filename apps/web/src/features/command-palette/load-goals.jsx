"use client";

import { useEffect } from "react";
import { useGoals } from "@/features/goals";
import { SPEC_KIND_META, SPEC_VARIANTS, useGoalSpecs } from "@/features/goal-specs";

/**
 * Reads the goals for search. A component and not a hook in the palette, so
 * that they load when search opens and only on a hub that has goals: the
 * palette itself is mounted on every page of every hub.
 */
export function LoadGoals({ onGoals }) {
  const { allGoals } = useGoals();
  const { specs } = useGoalSpecs();
  const goals = allGoals.l1s.flatMap((l1) =>
    l1.l2s.map((g) => {
      const kind = SPEC_KIND_META[specs.get(g.id)?.widget];
      return {
        id: g.id,
        code: g.code,
        title: g.title || g.code || "Untitled goal",
        objective: l1.title,
        byHand: Boolean(kind) && kind.variant !== SPEC_VARIANTS.AUTO,
      };
    }),
  );
  // The stores hand out a new tree on every render; its text says when it really changed.
  const text = JSON.stringify(goals);
  useEffect(() => onGoals(JSON.parse(text)), [text, onGoals]);
  return null;
}
