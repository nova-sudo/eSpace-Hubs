"use client";

import { useGoals } from "@/features/goals";

/** One of the person's goals: `{ goal, ready }`, where `goal` is null until it is found. */
export function useGoal(goalId) {
  const { allGoals, fetched } = useGoals();
  const goal = (allGoals?.l1s ?? []).flatMap((l1) => l1.l2s ?? []).find((g) => g.id === goalId) ?? null;
  return { goal, ready: fetched };
}

/** The goal's own due date, as a day. */
export const goalDue = (goal) => (goal?.dueDate ? String(goal.dueDate).slice(0, 10) : null);
