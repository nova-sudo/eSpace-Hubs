/**
 * Repairs for automatic trackers the model half-parks. Both shapes pass
 * `validateSpec`, so nothing downstream would catch them:
 *
 *   kind "hybrid"   No automatic widget has a place to log by hand; only
 *                   SCORECARD does, through its components. A standalone
 *                   hybrid is owed entries nobody can make, and stops
 *                   counting as automatic on the boards.
 *   `untrackable`   On a tracker that runs from the user's tools, this parks
 *                   the whole goal because one part of it isn't measured.
 *
 * What the tracker leaves out is stated in `reasoning`, never dropped.
 */

import { SPEC_KIND_META, SPEC_VARIANTS, validateSpec } from "@espace-devhub/shared/goal-specs";

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * Trackers with a known unmeasured part (hours saved, preventive actions,
 * on-call cover), each with the catalogue's default source. Choosing one of
 * these means the rest of the goal can be tracked. Any other widget next to
 * `untrackable` is only a best guess, so that goal stays parked.
 */
const PARTLY_MEASURED: Record<string, Obj> = {
  ASSISTED_SHARE: { metric: "assisted_share", target: { op: ">=", value: 70 } },
  DEFECT_RATE: { metric: "defect_rate", target: { op: "<=", value: 10 } },
  RESTORE_TIME: { metric: "restore_time", target: { op: "<=", value: 120 } },
};

function isStandaloneAuto(widget: unknown): widget is string {
  if (typeof widget !== "string" || widget === "SCORECARD") return false;
  const meta = (SPEC_KIND_META as Record<string, { variant?: string } | undefined>)[widget];
  return meta?.variant === SPEC_VARIANTS.AUTO;
}

function withNote(reasoning: unknown, note: string): string {
  const base = str(reasoning);
  return base ? `${base} ${note}` : note;
}

export function normalizeAutoSpec(candidate: Obj): Obj {
  if (!isStandaloneAuto(candidate.widget)) return candidate;
  let spec = candidate;

  if (spec.kind === SPEC_VARIANTS.HYBRID) {
    const prompt = str(asObj(spec.manual)?.prompt);
    spec = {
      ...spec,
      kind: SPEC_VARIANTS.AUTO,
      manual: null,
      // The model said the number is only half of the goal, so a threshold on
      // it can't grant a tier; the AI grades against the full criteria.
      tierScale: null,
      ...(prompt ? { reasoning: withNote(spec.reasoning, `Not tracked here: "${prompt}"`) } : {}),
    };
  }

  const defaults = PARTLY_MEASURED[candidate.widget];
  const reason = str(asObj(spec.untrackable)?.reason);
  if (defaults && spec.untrackable != null) {
    spec = {
      ...spec,
      kind: SPEC_VARIANTS.AUTO,
      manual: null,
      untrackable: null,
      ...(reason
        ? { reasoning: withNote(spec.reasoning, `Limitation: ${reason}${/[.!?]$/.test(reason) ? "" : "."}`) }
        : {}),
    };
    // A parked spec may leave `source` out or half-written.
    if (!validateSpec(spec).ok) {
      spec.source = { provider: "combined", window: "quarter", ...defaults };
    }
  }
  return spec;
}
