/** How claims are chosen and worded. Pure, tested in claim-model.test.js. */

import { claimInWords, isCurrentClaim } from "@espace-devhub/shared/goal-specs";

/** A scorecard part ("g1::sc0") belongs to its goal ("g1"). */
export const goalOf = (id) => (typeof id === "string" ? id.replace(/::sc\d+$/, "") : null);

/**
 * The claims that still speak for a goal, newest first: one per part and per
 * defect (the latest answer counts), every explanation.
 */
export function currentClaims(all, goalId, now = Date.now()) {
  const goal = goalOf(goalId);
  if (!goal) return [];
  const seen = new Set();
  return (Array.isArray(all) ? all : []).filter((c) => {
    if (c.goalId !== goal || !isCurrentClaim(c, now)) return false;
    if (c.kind === "explanation") return true;
    const key = `${c.kind} ${c.subject}`;
    return !seen.has(key) && seen.add(key);
  });
}

const STATES = {
  pending: { tone: "lemon", label: "Waiting for your manager" },
  confirmed: { tone: "mint", label: "Confirmed" },
  declined: { tone: "peach", label: "Not confirmed" },
};

export const claimState = (claim) => STATES[claim?.status] ?? STATES.pending;

/** The claim about one part for a goal's saved reading, or that nobody said anything about it. */
export function partWords(claims, id, label) {
  const claim = claims.find((c) => c.kind === "part" && c.subject === id);
  return claim ? claimInWords(claim) : `${label.toLowerCase()}: not measured`;
}

export const explanationWords = (claims) => claims.filter((c) => c.kind === "explanation").map(claimInWords);

/** Everything claimed except defects, which the rate itself accounts for. */
export const claimWords = (claims) => claims.filter((c) => c.kind !== "defect").map(claimInWords);
