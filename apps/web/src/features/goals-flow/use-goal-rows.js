"use client";

/**
 * Everything the goal surfaces derive from the stores, once: the goal tree as
 * rows (`{ l1, l2s: [{ goal, spec, status, invalidSpec, reading }], rollup }`)
 * and the whole-cycle numbers. The map, the timeline/board page and the goal
 * page all read this, so a goal can't be "behind" on one and "up to date"
 * on another.
 */

import { useMemo, useSyncExternalStore } from "react";
import { useGoals } from "@/features/goals";
import { useGoalWidgetItems } from "@/features/goal-widgets";
import { fetchInputs, getInputsState, goalPath, loggedTotals, unmeasuredLine, useAllGoalInputs, useConnectedProviders } from "@/features/goal-inputs";
import { useAllGoalContext } from "@/features/goal-context";
import { useGoalLocks } from "@/features/goal-locks";
import { useSnapshots } from "@/features/snapshots";
import {
  getGoalLiveReadingsServerSnapshot,
  getGoalLiveReadingsSnapshot,
  getGoalTiersSnapshot,
  getGoalTiersServerSnapshot,
  getManagerVerdictsServerSnapshot,
  getManagerVerdictsSnapshot,
  latestSnapshotReading,
  subscribeGoalLiveReadings,
  subscribeGoalTiers,
  subscribeManagerVerdicts,
} from "@/features/goal-tiers";
import { ASSIGNED_GROUP_LABEL } from "@/features/assigned-goals";
import { ASSIGNED_ROOT_ID } from "@espace-devhub/shared/goal-specs";
import { goalStatusFor, objectiveRollup, statusCounts, weightedProgress } from "./goal-status";

/** The latest snapshot reading of a goal, with the week it was frozen in. */
function readingWithWeek(snapshots, goalId) {
  const reading = latestSnapshotReading(snapshots, goalId);
  if (!reading) return null;
  const week = snapshots.find((s) => s?.goalReadings?.[goalId] === reading)?.week;
  return { ...reading, week: String(week || "").split("-")[0] || null };
}

export function useGoalRows() {
  const { groupedItems, unclassifiedGoals, hasGoals, ready: itemsReady, loadError: itemsError, retryLoad: retryItems } = useGoalWidgetItems();
  const { allGoals } = useGoals();

  // Ticks from the stores the derived status reads synchronously — entries,
  // locks and tier verdicts. They're memo deps, not just re-render triggers:
  // without them a logged window re-rendered the page but left every status
  // memo holding its old value.
  const inputsTick = useAllGoalInputs();
  // Without the entries every past window reads as missed, so the pages wait
  // for them too: "3 to fill" must never flash up as "23 to fill".
  const inputs = getInputsState();
  const ready = itemsReady && inputs.fetched;
  const loadError = itemsError || (inputs.fetched ? null : inputs.error) || null;
  const retryLoad = () => {
    if (itemsError || !itemsReady) retryItems();
    if (!inputs.fetched) fetchInputs();
  };
  const locksTick = useGoalLocks();
  // Setup answers decide "Needs setup": without this tick a goal kept the
  // status it had before its answers arrived.
  const contextTick = useAllGoalContext();
  const tiersTick = useSyncExternalStore(subscribeGoalTiers, getGoalTiersSnapshot, getGoalTiersServerSnapshot);
  const managerTick = useSyncExternalStore(
    subscribeManagerVerdicts,
    getManagerVerdictsSnapshot,
    getManagerVerdictsServerSnapshot,
  );
  const liveTick = useSyncExternalStore(
    subscribeGoalLiveReadings,
    getGoalLiveReadingsSnapshot,
    getGoalLiveReadingsServerSnapshot,
  );
  const { snapshots } = useSnapshots();
  const connected = useConnectedProviders();

  // Merge in unclassified ("ghost") L2s next to their classified siblings —
  // `useGoalWidgetItems().groupedItems` only includes goals that already
  // have a spec, so an L1 whose goals are ALL unclassified would otherwise
  // never appear on the page at all. `spec: null` is what the views read to
  // mark a goal as needing classification.
  const mergedGroups = useMemo(() => {
    const byL1 = new Map(groupedItems.map((g) => [g.l1.id, { l1: g.l1, items: [...g.items] }]));
    for (const g of unclassifiedGoals) {
      const l1Id = g.parentL1Id;
      if (!l1Id) continue;
      if (!byL1.has(l1Id)) {
        byL1.set(l1Id, {
          l1: { id: l1Id, title: g.parentL1Title, category: null, weightage: null },
          items: [],
        });
      }
      byL1.get(l1Id).items.push({
        goal: { ...g, kind: "L2" },
        spec: null,
        invalidSpec: g.invalidSpec === true,
      });
    }
    return [...byL1.values()];
  }, [groupedItems, unclassifiedGoals]);

  /** One row per objective: its L2s with their derived status, plus the
   *  rollup the tile's ring and badge render. */
  const rows = useMemo(
    () =>
      mergedGroups.map((g) => {
        // Goals a manager assigned you arrive under a synthetic objective
        // the server titles "Shared goals"; on this page they read as
        // "Assigned to you" ("Shared with me" is the viewer page).
        const assignedRoot = g.l1.id === ASSIGNED_ROOT_ID;
        const l2s = g.items
          .filter((it) => it.goal?.kind === "L2")
          .map((it) => {
            const reading = readingWithWeek(snapshots, it.goal.id);
            return {
              ...it,
              // parentL1Rubric: the ladder falls back to the objective's written
              // rubric when the goal has none (same rule as the manager drawer).
              goal: {
                ...it.goal,
                parentL1Rubric: g.l1?.rubric || null,
                ...(assignedRoot ? { parentL1Title: ASSIGNED_GROUP_LABEL } : {}),
              },
              reading,
              status: goalStatusFor(it.goal.id, it.spec, reading, { connected, dueDate: it.goal.dueDate }),
            };
          });
        const l1 = assignedRoot ? { ...g.l1, title: ASSIGNED_GROUP_LABEL } : g.l1;
        return { l1, l2s, rollup: objectiveRollup(l2s.map((x) => x.status)) };
      }),
    // The status reads live stores; the ticks are what make this honest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mergedGroups, inputsTick, locksTick, contextTick, tiersTick, managerTick, liveTick, snapshots, connected],
  );

  /** `rows` in tree order, plus the objectives with no goal under them yet:
   *  the map draws those too, since adding a goal starts from there. */
  const treeRows = useMemo(() => {
    const byId = new Map(rows.map((r) => [r.l1.id, r]));
    return (allGoals?.l1s || [])
      .filter((l1) => l1.id && (l1.id !== ASSIGNED_ROOT_ID || byId.has(l1.id)))
      .map((l1) => {
        const row = byId.get(l1.id);
        if (!row) return { l1, l2s: [], rollup: objectiveRollup([]) };
        // An objective known only from its unclassified goals has no weight.
        return row.l1.weightage == null && l1.weightage != null
          ? { ...row, l1: { ...row.l1, weightage: l1.weightage } }
          : row;
      });
  }, [rows, allGoals]);

  const allStatuses = useMemo(() => rows.flatMap((r) => r.l2s.map((x) => x.status)), [rows]);
  // The summary is the CYCLE's number, so it is deliberately computed before
  // any filter — "missed only" changes what you're looking at, not where the
  // year stands.
  const summary = useMemo(
    () => ({
      counts: statusCounts(allStatuses),
      weighted: weightedProgress(rows.map((r) => ({ pct: r.rollup.pct, weight: r.l1.weightage }))),
      // "N of M check-ins" under the headline, and the goals that aren't in it.
      logged: loggedTotals(allStatuses),
      unmeasured: unmeasuredLine(allStatuses),
    }),
    [allStatuses, rows],
  );

  return {
    rows,
    treeRows,
    summary,
    snapshots,
    owedCount: allStatuses.filter((s) => s.owed).length,
    totalGoals: allStatuses.length,
    ghostCount: unclassifiedGoals.length,
    hasGoals,
    // L1s exist but none of them has an L2 — a different dead end from "no
    // goals at all", and it needs a different sentence.
    hasL2s: rows.some((r) => r.l2s.length > 0),
    ready,
    loadError,
    retryLoad,
  };
}

export { goalPath };
