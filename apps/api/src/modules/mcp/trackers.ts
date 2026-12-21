/**
 * Pure helpers behind preview_tracker / save_tracker: a readable preview of
 * a tracker spec, so an assistant can show the user what will be saved
 * before it is.
 */

import { validateSpec } from "@espace-devhub/shared/goal-specs";
import { projectSpec } from "../manager/goal-detail.js";

const MAX_PREVIEW_PERIODS = 12;

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export interface TrackerPreview {
  kind: string | null;
  widget: string | null;
  reasoning: string;
  howToLog: string | null;
  cadence: string | null;
  unit: string | null;
  target: { op: string; value: number; period: string | null } | null;
  automatic: { provider: string; metric: string; window: string } | null;
  fields: Array<{ id: string; label: string; kind: string; unit: string | null; optional: boolean }> | null;
  tiers: Array<{ tier: string; criterion: string | null }> | null;
  perPeriodTiers: Array<{ tier: string; criterion: string | null }> | null;
  untrackable: string | null;
  plan: {
    cadence: string | null;
    cycleStart: string | null;
    cycleEnd: string | null;
    periodCount: number;
    periods: Array<{ key: string; label: string; dueAt: string | null }>;
    morePeriods: number;
  } | null;
  contextQuestions: Array<{ id: string; prompt: string; kind: string; options: string[] | null }>;
  /** Build-your-own (COMPOSED) trackers wait for the manager's approval. */
  needsApproval: boolean;
}

export function trackerPreview(spec: Obj): TrackerPreview {
  const p = projectSpec(spec as Parameters<typeof projectSpec>[0]);
  const composed = asObj(spec.composed);
  const periods = Array.isArray(composed?.periods)
    ? (composed!.periods as unknown[]).map(asObj).filter((x): x is Obj => x != null)
    : [];
  const questions = Array.isArray(asObj(spec.context)?.questions)
    ? (asObj(spec.context)!.questions as unknown[]).map(asObj).filter((x): x is Obj => x != null)
    : [];
  const ladder = (rows: Array<{ key: string; criterion: string | null }> | null | undefined) =>
    rows ? rows.map((r) => ({ tier: r.key, criterion: r.criterion })) : null;
  return {
    kind: p?.kindLabel ?? null,
    widget: p?.widget ?? null,
    reasoning: p?.reasoning ?? "",
    howToLog: p?.prompt ?? null,
    cadence: p?.cadence ?? null,
    unit: p?.unit ?? null,
    target: p?.target ?? null,
    automatic: p?.source ?? null,
    fields: p?.fields?.map((f) => ({ id: f.id, label: f.label, kind: f.kind, unit: f.unit, optional: f.optional })) ?? null,
    tiers: ladder(p?.tiers),
    perPeriodTiers: p?.cadenceFallback ? null : ladder(p?.cadenceTiers),
    untrackable: p?.untrackable?.reason ?? null,
    plan: composed
      ? {
          cadence: str(composed.cadence),
          cycleStart: str(composed.cycleStart),
          cycleEnd: str(composed.cycleEnd),
          periodCount:
            periods.length || (typeof composed.periodCount === "number" ? composed.periodCount : 0),
          periods: periods.slice(0, MAX_PREVIEW_PERIODS).map((x, i) => ({
            key: str(x.key) ?? `p${i + 1}`,
            label: str(x.label) ?? "",
            dueAt: str(x.dueAt),
          })),
          morePeriods: Math.max(0, periods.length - MAX_PREVIEW_PERIODS),
        }
      : null,
    contextQuestions: questions.map((q, i) => ({
      id: str(q.id) ?? `q${i + 1}`,
      prompt: str(q.prompt) ?? "",
      kind: str(q.kind) ?? "text",
      options: Array.isArray(q.options) ? (q.options.filter((o) => typeof o === "string") as string[]) : null,
    })),
    needsApproval: spec.widget === "COMPOSED",
  };
}

/** Server-owned or derived fields a caller's spec must not carry in. */
const SERVER_OWNED = ["approval", "tiersLocked"] as const;

/**
 * Check a spec the way saving will (the shared validateSpec), for the goal
 * it is meant for. Returns the normalized spec or the validator's errors.
 */
export function checkTrackerSpec(
  goalId: string,
  raw: unknown,
): { ok: true; spec: Obj } | { ok: false; errors: string[] } {
  const obj = asObj(raw);
  if (!obj) return { ok: false, errors: ["spec: must be an object"] };
  if (typeof obj.goalId === "string" && obj.goalId && obj.goalId !== goalId) {
    return { ok: false, errors: [`spec.goalId "${obj.goalId}" is for another goal than "${goalId}".`] };
  }
  const clean: Obj = { ...obj, goalId };
  for (const k of SERVER_OWNED) delete clean[k];
  const r = validateSpec(clean);
  if (!r.ok) return { ok: false, errors: r.errors.slice(0, 20) };
  return { ok: true, spec: r.spec as unknown as Obj };
}
