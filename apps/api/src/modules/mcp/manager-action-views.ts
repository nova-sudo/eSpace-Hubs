/**
 * The JSON the manager action tools return. Pure, and the source of the
 * types the in-chat cards render (cards/shared/manager-actions.tsx).
 */

import type { GoalTier } from "../../db/types.js";
import { TIER_LABEL, TIERS, type ApprovalItem, type DelegatedItem, type DisputedGrade } from "../manager/actions.js";
import type { TeamClaim } from "../goal-claims/service.js";
import type { AssignablePerson } from "./manager-actions.js";
import { trackerPreview } from "./trackers.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Tier names as stored on a spec's ladder. */
export const LADDER_ROW = {
  not_achieved: "notAchieved",
  achieved: "achieved",
  over_achieved: "overAchieved",
  role_model: "roleModel",
} as const;

export type Levels = Record<GoalTier, string | null>;

/** A stored ladder under the tier names every other tool uses. */
function levelsView(ladder: Record<string, string> | null): Levels | null {
  if (!ladder) return null;
  return Object.fromEntries(TIERS.map((t) => [t, ladder[LADDER_ROW[t]] ?? null])) as Levels;
}

const waitingDays = (since: number | null, now: Date) =>
  since === null ? null : Math.max(0, Math.floor((now.getTime() - since) / DAY_MS));

export function approvalsView(items: ApprovalItem[], now: Date) {
  return {
    count: items.length,
    approvals: items.map((i) => ({
      user: { id: i.user.id, name: i.user.displayName, department: i.user.department },
      goal: i.goal,
      submittedAt: i.submittedAt === null ? null : new Date(i.submittedAt).toISOString(),
      waitingDays: waitingDays(i.submittedAt, now),
      cadence: i.cadence,
      fields: i.fields,
      automatic: i.autoFields,
      periods: i.periods,
      levels: levelsView(i.tiers),
      levelsPerPeriod: levelsView(i.cadenceTiers),
    })),
  };
}
export type ApprovalsData = ReturnType<typeof approvalsView>;

export function gradingQueueView(queue: DelegatedItem[], disputes: DisputedGrade[], now: Date) {
  const toGrade = queue.filter((i) => !i.verdict);
  return {
    toGrade: toGrade.map((i) => ({
      user: { id: i.user.id, name: i.user.displayName, department: i.user.department },
      goal: i.goal,
      tracker: i.kindLabel,
      why: i.note || null,
      waitingDays: waitingDays(i.since ? Date.parse(i.since) : null, now),
      levels: levelsView(i.tiers),
    })),
    disputes: disputes.map((d) => ({
      user: { id: d.user.id, name: d.user.displayName },
      goal: d.goal,
      gradeId: d.gradeId,
      tier: d.tier,
      myNote: d.note || null,
      gradedBy: d.gradedByName,
      gradedAt: d.gradedAt,
      period: d.periodKey,
      theirReason: d.dispute.note || null,
      disputedAt: d.dispute.at,
    })),
    alreadyGraded: queue.length - toGrade.length,
    tiers: TIERS.map((t) => ({ value: t, label: TIER_LABEL[t] })),
  };
}
export type GradingQueueData = ReturnType<typeof gradingQueueView>;

export const claimRow = (c: TeamClaim) => ({
  id: c.id,
  user: { id: c.user.id, name: c.user.displayName },
  goal: c.goal,
  kind: c.kind,
  about: c.subjectLabel,
  /** For a defect, the pull request that fixed it. */
  fix: c.kind === "defect" && /^https?:/.test(c.subject) ? c.subject : null,
  text: c.text,
  url: c.url,
  period: c.period,
});
export type ClaimRow = ReturnType<typeof claimRow>;

export function claimsView(claims: TeamClaim[], now: Date) {
  return {
    count: claims.length,
    claims: claims.map((c) => ({ ...claimRow(c), waitingDays: waitingDays(Date.parse(c.createdAt), now) })),
  };
}
export type ClaimsData = ReturnType<typeof claimsView>;

export function assignablePeopleView(people: AssignablePerson[], managerId: string) {
  return people.map((x) => ({
    id: x.id,
    name: x.displayName,
    email: x.email,
    canFill: x.canFill,
    myReport: x.managerId === managerId,
  }));
}
export type AssignablePeople = ReturnType<typeof assignablePeopleView>;

export function sharedGoalPreview(title: string, spec: Record<string, unknown>, notCovered: string[]) {
  // A shared goal needs no approval: the person assigning it is the approval.
  const { needsApproval: _n, ...preview } = trackerPreview(spec);
  return { saved: false as const, title, preview, ...(notCovered.length ? { notCovered } : {}), spec };
}
export type SharedGoalPreview = ReturnType<typeof sharedGoalPreview>;
