/** What a goal's number is: which trackers have one, its unit, its target. Pure. */

import { SPEC_KIND_META, SPEC_VARIANTS } from "@espace-devhub/shared/goal-specs";

/** Kinds whose snapshot keeps a count of tickets or PRs, not the goal's own number. */
const NOT_ITS_NUMBER = new Set(["TICKET_CYCLE", "CODE_RUBRIC"]);
const LOGGED_NUMBERS = new Set(["COUNTER", "SCALE", "DATE_LOG"]);
/** Kinds whose number is a share, whether or not the tracker names a unit. */
const SHARES = new Set(["LINKAGE", "FIRST_PASS_RATE", "ASSISTED_SHARE", "LABEL_SHARE", "TICKET_TYPE_SHARE", "DEFECT_RATE", "BUILD_PASS_RATE", "SCORECARD"]);
const isAuto = (spec) => SPEC_KIND_META[spec?.widget]?.variant === SPEC_VARIANTS.AUTO;

/** Do this tracker's snapshot readings hold the number the goal is judged on? */
export function hasOwnNumber(spec) {
  if (!spec || NOT_ITS_NUMBER.has(spec.widget)) return false;
  return LOGGED_NUMBERS.has(spec.widget) || isAuto(spec);
}

/** "%" sticks to the number; a word stands apart; no unit says nothing. */
export function unitOf(spec) {
  const share = SHARES.has(spec?.widget) && spec.source?.labelMode !== "count";
  const unit = spec?.tierScale?.unit || spec?.manual?.unit || (share ? "%" : "");
  if (!unit) return "";
  return unit === "%" ? "%" : ` ${unit}`;
}

/** The number a good reading reaches: the tracker's target, else its first level. */
export function numericTarget(spec) {
  const target = spec?.source?.target || spec?.manual?.target;
  if (target?.value != null && Number.isFinite(Number(target.value))) {
    return { value: Number(target.value), op: target.op || null };
  }
  const scale = spec?.tierScale;
  if (Number.isFinite(scale?.achieved)) return { value: scale.achieved, op: scale.direction === "lower" ? "<=" : ">=" };
  return null;
}
