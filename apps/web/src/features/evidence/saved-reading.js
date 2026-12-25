/**
 * The last number a weekly snapshot saved for a goal whose tool isn't
 * connected now: "Last saved 90% in W51, GitHub isn't connected now". One
 * statement, so an old number is never read as today's. Pure.
 */

import { SPEC_KINDS as K } from "@espace-devhub/shared/goal-specs";
import { offText } from "./reading-gap";

const percent = (n) => `${n}%`;
const count = (one, many) => (n) => `${n} ${n === 1 ? one : many}`;
const pullRequests = count("PR", "PRs");

/** What each saved number is. Not here (ticket cycle, code rubric): what is saved isn't the goal's own number. */
const TEXT = {
  [K.MERGED_COUNT]: count("merged PR", "merged PRs"),
  [K.REVIEW_ROUNDS]: count("review round", "review rounds"),
  [K.TURNAROUND]: count("hour", "hours"),
  [K.DEPLOY_FREQUENCY]: count("deploy", "deploys"),
  [K.RESTORE_TIME]: count("minute", "minutes"),
  [K.LEAD_TIME]: count("minute", "minutes"),
  [K.LINKAGE]: percent,
  [K.FIRST_PASS_RATE]: percent,
  [K.ASSISTED_SHARE]: percent,
  [K.LABEL_SHARE]: percent,
  [K.TICKET_TYPE_SHARE]: percent,
  [K.DEFECT_RATE]: percent,
  [K.BUILD_PASS_RATE]: percent,
  [K.SCORECARD]: percent,
};

/** "W51-2026" → "W51", with the year when it isn't this one. */
function weekText(week, year) {
  const [w, y] = String(week).split("-");
  return !y || Number(y) === year ? w : `${w} ${y}`;
}

/**
 * @param {object} f
 * @param {object} f.spec
 * @param {string} f.goalId
 * @param {Array}  f.snapshots  newest first
 * @param {object} f.missing    `missingConnection()`
 * @returns {{ value: string, saved: true, missing: string }|null}
 */
export function savedReading({ spec, goalId, snapshots, missing, now = Date.now() }) {
  const text = spec?.source?.labelMode === "count" ? pullRequests : TEXT[spec?.widget];
  if (!text) return null;
  for (const s of snapshots || []) {
    const r = s?.goalReadings?.[goalId];
    const n = r?.cumulative;
    if (!Number.isFinite(n)) continue;
    // An old lead time lost its unit.
    if (spec.widget === K.LEAD_TIME && r.unit !== "min") continue;
    // A week saved with no tool connected holds 0s nobody measured.
    if (n === 0 && !(s.merged > 0 || s.reviews > 0)) continue;
    const value = text(Math.round(n * 10) / 10);
    const week = weekText(s.week, new Date(now).getFullYear());
    return { value: `Last saved ${value} in ${week}, ${offText(missing)} now`, saved: true, missing: missing.label };
  }
  return null;
}
