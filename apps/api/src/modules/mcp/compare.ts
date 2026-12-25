/**
 * compare_goals: a few goals beside each other. Pure. Each goal's facts are
 * the ones goal_health states; what is added is whether their numbers can be
 * held against each other at all.
 */

import { TIER_LABEL } from "./analysis.js";
import { againstTarget, isLimit, withUnit } from "./standing.js";
import type { goalHealthView } from "./views.js";

type Health = ReturnType<typeof goalHealthView>;

export function compareGoals(ids: readonly string[], health: Health) {
  const byId = new Map(health.objectives.flatMap((o) => o.goals).map((g) => [g.id, g]));
  const now = Date.parse(`${health.timeline.today}T00:00:00Z`);
  const goals = ids.flatMap((id) => {
    const g = byId.get(id);
    if (!g) return [];
    const t = g.target;
    return [{
      id: g.id,
      title: g.title,
      /** "4 sessions", or the latest saved value of a goal without a target. */
      value: t ? withUnit(t.have, t.unit) : (g.reading?.text ?? null),
      /** "at least 12 sessions", "at most 120 minutes". */
      target: t ? `${isLimit(t.op) ? "at most" : t.op === "=" ? "exactly" : "at least"} ${withUnit(t.need, t.unit)}` : null,
      progress: t ? againstTarget(t.have, { op: t.op, value: t.need }, t.unit, t.span !== null) : null,
      pace: t ? { verdict: t.verdict, label: t.label, tone: t.tone } : null,
      status: { key: g.status, label: g.statusLabel },
      logged: g.counts && g.counts.total > 0 ? { done: g.counts.logged, missing: g.counts.missing, total: g.counts.total } : null,
      automatic: g.automatic,
      dueDate: g.dueDate,
      daysLeft: g.dueDate ? Math.round((Date.parse(`${g.dueDate}T00:00:00Z`) - now) / 86_400_000) : null,
      tier: g.tier ? { key: g.tier.tier, label: (TIER_LABEL as Record<string, string>)[g.tier.tier] ?? g.tier.tier, by: g.tier.source } : null,
    }];
  });
  const measured = ids.map((id) => byId.get(id)?.target ?? null);
  const [first] = measured;
  // The same word over a different stretch of time, or read the other way round, isn't the same number.
  const sameUnit = measured.every((t) => t && first && t.unit !== "" && t.unit.toLowerCase() === first.unit.toLowerCase() && t.span === first.span && isLimit(t.op) === isLimit(first.op));
  return {
    goals,
    sameUnit,
    note: sameUnit ? null : "These goals don't count the same thing, so their numbers can't be compared with each other. Their pace and tier can.",
  };
}

export type GoalComparison = ReturnType<typeof compareGoals>;

export function compareText({ goals, note }: GoalComparison): string {
  const days = (n: number | null) => (n === null ? "no end date" : n < 0 ? "ended" : n === 0 ? "ends today" : `${n} ${n === 1 ? "day" : "days"} left`);
  return [
    note,
    ...goals.map((g) => `- ${g.title}: ${[
      g.pace && g.progress ? `${g.pace.label}, ${g.progress}` : g.value ? `${g.value}, no target to hold it against` : "No number against a target",
      g.logged ? `${g.logged.done} of ${g.logged.total} periods logged` : g.automatic ? "Measured automatically" : null,
      days(g.daysLeft),
      g.tier ? `${g.tier.label}, graded by ${g.tier.by === "ai" ? "AI" : "the manager"}` : "Not graded yet",
    ].filter(Boolean).join(". ")}.`),
  ].filter(Boolean).join("\n");
}
