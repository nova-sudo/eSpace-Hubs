/**
 * Tracker proposals that wait for a review, kept in this browser so a reload
 * doesn't lose them. One entry, stamped with the user it belongs to: anybody
 * else's is dropped on read. Saving, discarding and signing out clear it.
 */

import { ANALYSIS } from "./ai/analysis-events.js";

export const PROPOSALS_KEY = "espace-devhub:tracker-proposals";

const store = () => (typeof window === "undefined" ? null : window.localStorage);

/** The Review card reads a goal's title and objective from these events. */
const titlesOf = (events, pendingSpecs) => {
  const byGoal = new Map();
  for (const e of events ?? []) {
    if (e?.type === ANALYSIS.GOAL_STARTED && pendingSpecs[e.payload?.goalId]) byGoal.set(e.payload.goalId, e);
  }
  return [...byGoal.values()];
};

export function writeProposals(userId, { pendingSpecs, events }) {
  if (!userId) return;
  try {
    if (Object.keys(pendingSpecs).length === 0) store()?.removeItem(PROPOSALS_KEY);
    else store()?.setItem(PROPOSALS_KEY, JSON.stringify({ userId, pendingSpecs, events: titlesOf(events, pendingSpecs) }));
  } catch {
    /* full or blocked storage: the proposals still live in this tab */
  }
}

/** `{ pendingSpecs, events }` of this user, or null. */
export function readProposals(userId) {
  if (!userId) return null;
  try {
    const kept = JSON.parse(store()?.getItem(PROPOSALS_KEY) ?? "null");
    if (!kept) return null;
    if (kept.userId !== userId) {
      clearProposals();
      return null;
    }
    const pendingSpecs = Object.fromEntries(
      Object.entries(kept.pendingSpecs ?? {}).filter(([goalId, spec]) => spec?.widget && spec.goalId === goalId),
    );
    if (Object.keys(pendingSpecs).length === 0) return null;
    return { pendingSpecs, events: titlesOf(Array.isArray(kept.events) ? kept.events : [], pendingSpecs) };
  } catch {
    return null;
  }
}

export function clearProposals() {
  try {
    store()?.removeItem(PROPOSALS_KEY);
  } catch {
    /* nothing to clear */
  }
}
