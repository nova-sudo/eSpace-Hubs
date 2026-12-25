"use client";

/**
 * React hook over the API-backed goals store.
 *
 * Behavior:
 *   - First mount triggers `fetchGoals()` (idempotent — multiple
 *     concurrent useGoals consumers share one in-flight request).
 *   - Subsequent renders re-read in-memory state via
 *     useSyncExternalStore + the "goals:change" event.
 *   - On auth transitions, the auth wipe handler resets the store, so
 *     the next render from any subscribed component fires a fresh
 *     fetch for the new user.
 *
 * Returned shape mirrors the pre-refactor hook so call sites that
 * destructured `{ goals, total, weights }` keep working. Added
 * `loading` / `error` so editor components can show a spinner or a
 * "couldn't save" banner.
 */

import { useEffect, useSyncExternalStore } from "react";
import {
  fetchGoals,
  getGoalsState,
  subscribeGoals,
  GOALS_SCHEMA_VERSION,
} from "./goals-store";
import { withoutDrafts } from "./goals-drafts";

const SERVER_SNAPSHOT_KEY = JSON.stringify({
  loading: false,
  fetched: false,
  attempted: false,
  error: null,
  l1s: [],
  assigned: [],
  updatedAt: null,
  draftIds: [],
  saveState: "idle",
});

function getSnapshot() {
  // useSyncExternalStore requires snapshot stability across renders
  // when nothing has changed. Stringifying is the simplest equality
  // shim: same state → same string → React.memo / dep arrays settle.
  return JSON.stringify(getGoalsState());
}
function getServerSnapshot() {
  return SERVER_SNAPSHOT_KEY;
}

export function useGoals() {
  const raw = useSyncExternalStore(
    subscribeGoals,
    getSnapshot,
    getServerSnapshot,
  );
  const stateSnapshot = JSON.parse(raw);

  // Kick off the initial fetch the first time any consumer mounts
  // after an auth transition or app boot. fetchGoals is idempotent —
  // concurrent calls share the same in-flight promise. Gated on
  // `attempted`, NOT `fetched`: a failed fetch settles with
  // `fetched:false`, and gating on that refired this effect forever —
  // an infinite spinner that hammered the API. Failures now settle
  // once; recovery is the user-facing retry (or the next auth
  // transition, which resets the store).
  useEffect(() => {
    if (!stateSnapshot.attempted && !stateSnapshot.loading) {
      void fetchGoals();
    }
  }, [stateSnapshot.attempted, stateSnapshot.loading]);

  const goals = {
    schemaVersion: GOALS_SCHEMA_VERSION,
    l1s: withoutDrafts(stateSnapshot.l1s, stateSnapshot.draftIds),
  };
  // Own tree + the read-only "Shared goals" L1. Surfaces that RENDER and
  // FILL goals use this; anything that edits, weights, imports or
  // re-analyzes the tree keeps using `goals` (own only) — so a consumer
  // that's missed simply doesn't show shared goals, the safe way to fail.
  const assigned = Array.isArray(stateSnapshot.assigned) ? stateSnapshot.assigned : [];
  const allGoals = {
    schemaVersion: GOALS_SCHEMA_VERSION,
    l1s: assigned.length ? [...goals.l1s, ...assigned] : goals.l1s,
  };

  const totalL1 = goals.l1s.length;
  const totalL2 = goals.l1s.reduce((sum, l1) => sum + l1.l2s.length, 0);
  const weightSum = goals.l1s.reduce(
    (sum, l1) => sum + (Number(l1.weightage) || 0),
    0,
  );

  return {
    goals,
    // For the goals editor only: the tree with the untitled objectives and
    // goals being written, which of them are, and where the last edit is.
    editing: { l1s: stateSnapshot.l1s, draftIds: stateSnapshot.draftIds, saveState: stateSnapshot.saveState },
    assigned,
    allGoals,
    total: { l1s: totalL1, l2s: totalL2 },
    weights: { total: weightSum, remaining: Math.max(0, 100 - weightSum) },
    loading: stateSnapshot.loading,
    // `fetched` flips true once the first load settles (even on an empty
    // server). Consumers gate their empty state on this so it never
    // flashes before hydration: `!fetched → loader`.
    fetched: stateSnapshot.fetched,
    error: stateSnapshot.error,
    // Explicit user-driven retry after a failed load. fetchGoals ignores
    // the `attempted` gate — that gate only stops the AUTOMATIC refetch
    // loop, never a person clicking "Retry".
    retry: fetchGoals,
  };
}
