/**
 * Repairs for automatic trackers the model gets half right. Every shape here
 * passes `validateSpec`, so nothing downstream would catch it:
 *
 *   kind "hybrid"   No automatic widget has a place to log by hand; only
 *                   SCORECARD does, through its components. A standalone
 *                   hybrid is owed entries nobody can make, and stops
 *                   counting as automatic on the boards.
 *   `untrackable`   On a tracker that runs from the user's tools, this parks
 *                   the whole goal because one part of it isn't measured.
 *   `tierScale`     Grades on the number alone. When a tier also asks for
 *                   something the number can't show, 95% would be a role
 *                   model with the rest unchecked.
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

/**
 * The words a tier can use and still be about nothing but the number. An
 * allowlist on purpose: a word missing here only sends the goal to the AI
 * grader, which reads the whole tier, while a condition slipping past a
 * blocklist would hand out the tier unchecked.
 */
const NUMBER_ONLY_WORDS = new Set(
  (
    "a an the of in on to or and by with at is are was were be your my this that per each every all any no zero " +
    "least most less more fewer than under over below above up between within exceeds exceeded " +
    "percent quarter quarterly minute minutes min mins hour hours h " +
    "pr prs mr mrs pull merge request requests merged share rate " +
    "ai assisted assistance assistant agentic tool tools claude code copilot cursor made carry carrying show label labels labelled " +
    "post delivery defect defects escaped need needed later fix fixes " +
    "dev development environment environments restore restores restored restoration restorations restoring time"
  ).split(" "),
);

/** A whole sentence like "Hours saved are not measured": it tells, it doesn't ask. */
const DISCLAIMER = /^[^,:\d]*\b(?:is|are) not (?:measured|tracked)$/i;

function asksForMoreThanTheNumber(criterion: unknown): boolean {
  return str(criterion)
    .split(/[.;](?=\s|$)/)
    .filter((sentence) => !DISCLAIMER.test(sentence.trim()))
    .some((sentence) =>
      (sentence.toLowerCase().match(/\p{L}+/gu) ?? []).some((word) => !NUMBER_ONLY_WORDS.has(word)),
    );
}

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

  if (defaults && Object.values(asObj(spec.tiers) ?? {}).some(asksForMoreThanTheNumber)) {
    spec = { ...spec, tierScale: null };
  }
  return spec;
}
