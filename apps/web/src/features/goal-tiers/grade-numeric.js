/**
 * Deterministic tier grading — the W1 "close the loop" core.
 *
 * When a spec carries a numeric `tierScale`, the tier is decided by
 * comparing the widget's own reading to the thresholds — no AI call. This
 * makes grading instant, free, and ALWAYS consistent with the number the
 * widget displays (the bug being fixed: the AI grader saying "the provided
 * data doesn't help me rank it"). Qualitative widgets (no tierScale, or no
 * numeric reading) still fall back to the AI grader.
 *
 * Pure — no React, no IO.
 */

import { SPEC_KINDS, SPEC_KIND_META, SPEC_VARIANTS } from "@/features/goal-specs";
import { quarterOf } from "@/lib/quarter";

const TIER_LABELS = {
  not_achieved: "not achieved",
  achieved: "achieved",
  over_achieved: "over achieved",
  role_model: "role model",
};

function fmt(n) {
  if (!Number.isFinite(n)) return String(n);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

/**
 * Grade a numeric `value` against a validated `tierScale`. Returns a verdict
 * { tier, reasoning, confidence } or null when it can't grade.
 */
export function gradeNumericTier(value, tierScale) {
  if (typeof value !== "number" || !Number.isFinite(value) || !tierScale) {
    return null;
  }
  const { direction, achieved, overAchieved, roleModel, unit } = tierScale;
  const meets = (threshold) => {
    if (threshold == null || !Number.isFinite(threshold)) return false;
    return direction === "lower" ? value <= threshold : value >= threshold;
  };

  let tier;
  if (meets(roleModel)) tier = "role_model";
  else if (meets(overAchieved)) tier = "over_achieved";
  else if (meets(achieved)) tier = "achieved";
  else tier = "not_achieved";

  const u = unit ? ` ${unit}` : "";
  const cmp = direction === "lower" ? "≤" : "≥";
  const achievedTxt =
    achieved != null ? ` (achieved at ${cmp} ${fmt(achieved)}${u})` : "";
  return {
    tier,
    reasoning: `${fmt(value)}${u} → ${TIER_LABELS[tier]}${achievedTxt}.`,
    confidence: "high",
  };
}

/**
 * One rung of a numeric ladder in words ("30 merged PRs or more"), for a goal
 * whose levels were never written out. Null when that rung has no threshold.
 */
export function tierRangeText(tierScale, tier) {
  if (!tierScale) return null;
  const lower = tierScale.direction === "lower";
  const unit = tierScale.unit === "%" ? "%" : tierScale.unit ? ` ${tierScale.unit}` : "";
  const at = {
    not_achieved: tierScale.achieved,
    achieved: tierScale.achieved,
    over_achieved: tierScale.overAchieved,
    role_model: tierScale.roleModel,
  }[tier];
  if (at == null || !Number.isFinite(at)) return null;
  if (tier === "not_achieved") return `${lower ? "Over" : "Under"} ${fmt(at)}${unit}`;
  return `${fmt(at)}${unit} or ${lower ? "less" : "more"}`;
}

/** Kinds whose number belongs to one calendar quarter and starts over in the next. */
const QUARTERLY_KINDS = new Set([SPEC_KINDS.ASSISTED_SHARE, SPEC_KINDS.DEFECT_RATE, SPEC_KINDS.RESTORE_TIME]);

/**
 * The stored readings that still describe today: `{ live, snapshot }`.
 *
 * Only quarterly kinds are filtered. Last quarter's number is not this
 * quarter's grade, and a live reading with no score means "no number yet",
 * which an older snapshot must not fill in.
 */
export function currentReadings(spec, live, snapshot, now = Date.now()) {
  if (!QUARTERLY_KINDS.has(spec?.widget)) return { live: live ?? null, snapshot: snapshot ?? null };
  const quarter = quarterOf(now);
  const liveNow = live && live.provenance?.window === quarter.label ? live : null;
  const usable = snapshot?.cadenceWindow === quarter.key && !(liveNow && !Number.isFinite(liveNow.score));
  return { live: liveNow, snapshot: usable ? snapshot : null };
}

/** Most recent snapshot reading for a goal (snapshots are newest-first). */
export function latestSnapshotReading(snapshots, goalId) {
  if (!Array.isArray(snapshots) || !goalId) return null;
  for (const s of snapshots) {
    const r = s?.goalReadings?.[goalId];
    if (r) return r;
  }
  return null;
}

/**
 * The ONE number a numeric ladder is graded on, or null while there isn't one.
 * The value the goal's own tile last published outranks a snapshot, which may
 * hold a single week. A tile that says its data is incomplete is never graded.
 *
 * `live` and `snapshot` are what `currentReadings` let through.
 */
export function gradedReadingFor(spec, entries, { live, snapshot } = {}) {
  if (live?.incomplete) return null;
  if (live && Number.isFinite(live.score)) return { value: live.score, unit: live.unit || "%" };
  return numericReadingFor(spec, entries, snapshot);
}

/**
 * Extract the single numeric reading a widget should be graded on.
 * Returns { value, unit } or null when there's no usable number yet
 * (→ caller shows "awaiting data" or falls back to the AI grader).
 *
 *   COUNTER   → sum of entries
 *   SCALE     → latest rating (1–5)
 *   DATE_LOG  → number of entries
 *   AUTO      → the captured snapshot reading's primary numeric field
 *   others    → null (qualitative: milestone, free-text, before-after,
 *               incident, rubric, scorecard → AI grader / completion)
 */
export function numericReadingFor(spec, entries, snapshotReading) {
  const widget = spec?.widget;
  const list = Array.isArray(entries) ? entries : [];
  const manualUnit = spec?.manual?.unit || null;

  switch (widget) {
    case SPEC_KINDS.COUNTER: {
      if (list.length === 0) return null;
      const sum = list.reduce((s, e) => s + (Number(e?.value) || 0), 0);
      return { value: sum, unit: manualUnit };
    }
    case SPEC_KINDS.SCALE: {
      const latest = list[list.length - 1];
      const v = Number(latest?.value);
      return Number.isFinite(v) ? { value: v, unit: "of 5" } : null;
    }
    case SPEC_KINDS.DATE_LOG:
      return list.length > 0 ? { value: list.length, unit: "entries" } : null;
    default: {
      // AUTO-family widgets read from the captured snapshot. Qualitative
      // manual widgets (milestone/free-text/etc.) aren't numerically gradeable
      // here — return null so the AI grader (or completion logic) handles them.
      if (SPEC_KIND_META[widget]?.variant !== SPEC_VARIANTS.AUTO) return null;
      const r = snapshotReading;
      if (!r || typeof r !== "object") return null;
      // Tier thresholds describe the goal's WINDOW total, so the
      // window-to-date cumulative must win. `weekContribution` is always
      // a number (0 included) on captured readings, so putting it first
      // meant `cumulative` was never reached — a dev with 41/30 merged
      // this quarter but 2 this week graded "not achieved".
      const raw =
        r.cumulative ?? r.weekContribution ?? r.value ?? null;
      const n = raw == null ? null : Number(raw);
      return Number.isFinite(n)
        ? { value: n, unit: spec?.source?.metric || null }
        : null;
    }
  }
}
