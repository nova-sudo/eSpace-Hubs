"use client";

/**
 * One status word per goal, and the objective rollup built out of it.
 *
 * Nothing here is new state: the status is READ from what the app already
 * decides elsewhere — the cadence windows (`cadenceWindowsFor`, which is
 * `buildCycleWindows` with this goal's locks applied) and the capped tier
 * verdict (`readCappedGoalTier`, the same number the tier badge shows). The
 * board columns, the tile badges and the summary counts are all projections
 * of those two, so a goal can never read "behind" in one view and "up to
 * date" in another.
 *
 * Reads the stores synchronously rather than through hooks, for the same
 * reason `flow-row-meta` does: the page has to rank, filter and count every
 * goal before any per-goal component mounts. Callers re-run these keyed on
 * the `useAllGoalInputs()` / `useGoalLocks()` / goal-tier store ticks.
 */

import {
  readGoalEntries,
  GOAL_STATUS,
  STATUS_META,
  goalStatus,
  withLogged,
  objectiveProgress,
  weightedProgress as weightedProgressCanonical,
  countStatuses,
  isScorecard,
  missingConnection,
  objectiveBadge,
  partlyFilledWindows,
  scorecardParts,
  scorecardStatus,
  splitNotConnected,
  withConnection,
} from "@/features/goal-inputs";
import { readLocks } from "@/features/goal-locks";
import { isContextComplete } from "@/features/goal-context";
import { goalTarget, readCappedGoalTier, readGoalLiveReading } from "@/features/goal-tiers";
import { SPEC_KIND_META, SPEC_VARIANTS } from "@/features/goal-specs";
import { isGoalReady } from "@/features/goal-widgets";
import { cadenceWindowsFor, tierColor } from "./flow-row-meta";

// The status vocabulary, the severity order and the roll-up maths are
// canonical in `goal-inputs/goal-progress` — this file only decides WHICH
// status a goal is in, from the cadence windows and the capped tier. Two
// surfaces each owning a copy is exactly how the Goals and Intelligence
// pages came to print different numbers for the same cycle.
export { GOAL_STATUS, STATUS_META };

/** The board's four columns, left to right. */
export const BOARD_COLUMNS = Object.freeze([
  GOAL_STATUS.NOT_LOGGED,
  GOAL_STATUS.BEHIND,
  GOAL_STATUS.ON_PACE,
  GOAL_STATUS.EXCEEDING,
]);

function lockedKeysFor(goalId) {
  const prefix = `${goalId}::`;
  const all = readLocks();
  const keys = new Set();
  for (const k of Object.keys(all)) {
    if (all[k] && k.startsWith(prefix)) keys.add(k.slice(prefix.length));
  }
  return keys;
}

/**
 * `{ status, tone, label, description, reason, logged, tier, cyc, pct, owed }`
 * for one goal — the shared `goalStatus` (goal-inputs), fed from this page's
 * stores: the cadence windows with locks applied and the capped tier.
 * `snapReading` is the goal's latest snapshot reading, the number an
 * auto-tracked goal is graded on until its tile has published a live one.
 *
 * Beside the status, as separate facts: `target` (goal-tiers `goalTarget`: its
 * number against its target, or null), `partly` (Map of the windows that are
 * only partly filled) and `missing` (the tool it needs connected, or absent).
 *
 * @param {object} [facts]
 * @param {Set<string>|null} [facts.connected]  `useConnectedProviders()`
 * @param {string|null} [facts.dueDate]         the goal's due date
 */
export function goalStatusFor(goalId, spec, snapReading = null, { connected = null, dueDate = null } = {}) {
  if (!goalId || !spec) {
    return {
      ...goalStatus({ hasTracker: false }),
      tier: null,
      cyc: null,
      pct: null,
      owed: false,
    };
  }

  const entries = readGoalEntries(goalId);

  // A goal that can't be logged yet — awaiting approval, delegated, needs
  // its setup questions, untrackable — is not "behind"; it needs setup.
  if (!isGoalReady(spec, isContextComplete(spec))) {
    return {
      ...goalStatus({ hasTracker: true, ready: false }),
      tier: null,
      cyc: null,
      pct: null,
      owed: false,
    };
  }

  const verdict = readCappedGoalTier(goalId, spec, entries, lockedKeysFor(goalId), snapReading);
  const tier = verdict?.tier || null;

  const live = readGoalLiveReading(goalId);
  const target = goalTarget({ spec, entries, live, snapshot: snapReading, dueDate });
  const missing = missingConnection(spec, connected);

  // A scorecard keeps nothing under its own id: its parts say where it stands.
  if (isScorecard(spec)) {
    const parts = scorecardParts(spec, goalId, { readEntries: readGoalEntries, lockedKeysFor });
    const goal = scorecardStatus(parts, { tier });
    return {
      ...withConnection(goal, missing),
      tier,
      cyc: null,
      target,
      expected: goal.pct == null ? null : 100,
      owed: goal.logged ? goal.logged.owed > 0 : false,
    };
  }

  // AUTO widgets read from the code hosts — there is nothing to log.
  const auto =
    SPEC_KIND_META[spec.widget]?.variant === SPEC_VARIANTS.AUTO && spec.kind !== SPEC_VARIANTS.HYBRID;
  const cyc = auto ? null : cadenceWindowsFor(goalId, spec);
  const goal = withLogged(
    goalStatus({
      hasTracker: true,
      auto,
      cycle: cyc,
      hasData: entries.length > 0,
      tier,
      cadence: cyc?.cadence ?? null,
    }),
    { spec, entries },
  );
  const owed = goal.logged ? goal.logged.owed > 0 : false;
  return {
    ...withConnection(goal, missing),
    tier,
    cyc,
    target,
    partly: cyc ? partlyFilledWindows(spec, entries, cyc) : null,
    expected: goal.pct == null ? null : 100,
    owed,
  };
}

/** The dot color for a goal's tier on a plain surface — the tint's `-text`
 *  token, or muted when ungraded. */
export function tierDotColor(tier) {
  return tierColor(tier) || "var(--muted-fg)";
}

/**
 * Rollup for one objective: the mean of its goals' "logged so far" (the
 * ring's number) plus its weakest MEASURED child's status (the tile's badge)
 * — the same `objectiveStatus` rule Home, Evidence and the manager use.
 */
export function objectiveRollup(statuses) {
  const list = statuses || [];
  // null, not 0, when nothing under the objective is measurable — an
  // auto-tracked objective is not a failed one.
  const pct = objectiveProgress(list.map((s) => s.pct));
  const badge = objectiveBadge(list) || { status: GOAL_STATUS.UNCLASSIFIED, ...STATUS_META[GOAL_STATUS.UNCLASSIFIED] };
  return { pct, expected: pct == null ? null : 100, ...badge };
}

/**
 * Weighted "logged so far" across the whole tree — each objective's rolled-up
 * percentage times its weight. Falls back to a flat average when
 * the imported tree carries no weightages.
 */
export function weightedProgress(rows) {
  return weightedProgressCanonical(rows);
}

/** `{ status, count, tone, label }` over every goal, worst first. */
export function statusCounts(statuses) {
  return splitNotConnected(countStatuses((statuses || []).map((s) => s.status)), statuses);
}
