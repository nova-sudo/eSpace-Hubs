"use client";

import { useMemo } from "react";
import { groupActions } from "./plan-checklist";
import { dayOf } from "./plan-editor";
import { useCompletionPlan } from "./use-completion-plan";

/**
 * The saved plan's actions that are late or due this week, by the Plan page's
 * own groups: `{ actions, ready, failed }`. A draft isn't a plan yet, so it has none.
 */
export function usePlanDue() {
  const { data, error } = useCompletionPlan();
  const today = dayOf();
  const actions = useMemo(
    () =>
      data?.status === "active"
        ? groupActions(data.goals, today).filter((g) => g.key === "late" || g.key === "week").flatMap((g) => g.actions)
        : [],
    [data, today],
  );
  return { actions, today, ready: Boolean(data || error), failed: Boolean(error && !data) };
}
