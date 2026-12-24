/**
 * Goal readings for "Snapshot now": what the current week's capture adds to
 * the readings the week already holds. Pure, so the rules can be tested.
 */

import { SPEC_KINDS } from "@/features/goal-specs";

/** Kinds counted from the merged-PR feed: without a code host they would read 0. */
const FROM_MERGED = new Set([
  SPEC_KINDS.MERGED_COUNT,
  SPEC_KINDS.REVIEW_ROUNDS,
  SPEC_KINDS.TURNAROUND,
  SPEC_KINDS.LINKAGE,
  SPEC_KINDS.FIRST_PASS_RATE,
  SPEC_KINDS.LABEL_SHARE,
  SPEC_KINDS.CODE_RUBRIC,
]);

const specOf = (specs, id) => (specs instanceof Map ? specs.get(id) : specs?.[id]);
const blank = (r) => r?.cumulative == null && r?.weekContribution == null;

/**
 * Lay a fresh capture over the week's saved readings. A fresh reading wins,
 * except where this capture could not have measured it: PR-based goals with no
 * code host, ticket goals and the Claude share (it doesn't load their data),
 * and a reading with no number where the week already has one.
 */
export function mergeNowReadings({ existing, captured, specs, hasCodeHost }) {
  const out = { ...(existing || {}) };
  for (const [goalId, reading] of Object.entries(captured || {})) {
    const widget = specOf(specs, goalId)?.widget;
    // Ticket goals need tickets and the Claude share needs the whole quarter's
    // PRs; Snapshot now loads neither, so the weekly capture keeps those.
    if (widget === SPEC_KINDS.TICKET_CYCLE || widget === SPEC_KINDS.ASSISTED_SHARE) continue;
    if (!hasCodeHost && FROM_MERGED.has(widget)) continue;
    if (blank(reading) && out[goalId]) continue;
    out[goalId] = reading;
  }
  return out;
}
