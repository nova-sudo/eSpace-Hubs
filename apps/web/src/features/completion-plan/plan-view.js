/**
 * Which view the Plan page shows, from what GET /completion-plan answered.
 * Pure; the page only draws the answer.
 */

/** Goals whose tracker doesn't say what each tier takes. */
export function needsLevels(page) {
  return (page?.unplannable ?? []).filter((g) => g.reason === "no_levels");
}

/**
 * loading · error · checklist (saved plan) · draft (not saved yet) ·
 * targets (nothing planned) · no-goals · needs-levels · top-tier
 */
export function planView({ data, error } = {}) {
  // A failed refresh keeps the plan on screen; only a first load can fail outright.
  if (!data) return error ? "error" : "loading";
  if (data.status === "active") return "checklist";
  if (data.status === "draft") return "draft";
  if (data.candidates.length > 0) return "targets";
  if (data.unplannable.length === 0) return "no-goals";
  return needsLevels(data).length > 0 ? "needs-levels" : "top-tier";
}

export function planCounts(goals) {
  const actions = goals.flatMap((g) => g.actions);
  return { done: actions.filter((a) => a.done).length, total: actions.length };
}
