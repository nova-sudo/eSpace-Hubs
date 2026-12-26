/**
 * What the manager action tools do, as one swappable object like `McpData`:
 * production calls the services behind the website's own manager routes
 * (manager/actions.ts, assigned-goals), tests hand in a stub.
 *
 * Every per-person call resolves the report through team-access.ts, the one
 * place that decides which people a manager reaches.
 */

import type { GoalTier, TierCriteria } from "../../db/types.js";
import { listManagerVerdictHistory, currentVerdictToJson } from "../../lib/manager-verdicts.js";
import { primaryRole } from "../../lib/user-roles.js";
import {
  archiveAssignedGoal,
  createAssignedGoal,
  createdSharedGoals,
  listAssignablePeople,
} from "../assigned-goals/controller.js";
import {
  decideApproval,
  listDelegatedQueue,
  listDisputedGrades,
  listPendingApprovals,
  setGoalVerdict,
  type ApprovalDecisionInput,
  type ApprovalItem,
  type DelegatedItem,
  type DisputedGrade,
  type GoalVerdictResult,
  type ManagerActor,
} from "../manager/actions.js";
import { listGoalCodes, listPolicies, removePolicy, setPolicy, type GoalCodeRow, type PolicyJson } from "../manager/tier-policies.js";
import type { ClaimJson } from "../goal-claims/claims.js";
import { decideClaim, listTeamClaims, type ClaimDecision, type TeamClaim } from "../goal-claims/service.js";
import type { NoteJson } from "../manager/report-surfaces.js";
import { loadReportNotes, removeReportNote, saveReportNote } from "../manager/surfaces-controller.js";
import { assertTeamAccess, resolveTeamReport } from "./team-access.js";
import type { McpPrincipal } from "./tokens.js";

export type AssignablePerson = Awaited<ReturnType<typeof listAssignablePeople>>[number];
export type SharedGoalRow = Awaited<ReturnType<typeof createdSharedGoals>>[number];
export type CurrentGrade = ReturnType<typeof currentVerdictToJson>;

export interface McpManagerActions {
  approvals(p: McpPrincipal): Promise<ApprovalItem[]>;
  toGrade(p: McpPrincipal): Promise<DelegatedItem[]>;
  disputes(p: McpPrincipal): Promise<DisputedGrade[]>;
  decide(
    p: McpPrincipal,
    userId: string,
    goalId: string,
    input: ApprovalDecisionInput,
  ): Promise<{ status: "approved" | "rejected"; goalTitle: string; laddersChanged: boolean; report: string }>;
  currentGrade(p: McpPrincipal, userId: string, goalId: string): Promise<CurrentGrade>;
  grade(
    p: McpPrincipal,
    userId: string,
    goalId: string,
    input: { tier: GoalTier; note: string; periodKey?: string },
  ): Promise<GoalVerdictResult & { report: string }>;
  /** My own 1:1 notes on a report. */
  notes(p: McpPrincipal, userId: string): Promise<{ report: string; notes: NoteJson[] }>;
  /** Write a note, or change the one with `noteId`. */
  saveNote(
    p: McpPrincipal,
    userId: string,
    noteId: string | null,
    input: { body?: string; visibility?: NoteJson["visibility"] },
  ): Promise<{ report: string; note: NoteJson }>;
  removeNote(p: McpPrincipal, userId: string, noteId: string): Promise<{ report: string }>;
  /** Active shared goals I created. */
  sharedGoals(p: McpPrincipal): Promise<SharedGoalRow[]>;
  archiveSharedGoal(p: McpPrincipal, id: string): Promise<{ title: string; people: number }>;
  people(p: McpPrincipal): Promise<AssignablePerson[]>;
  /** What my reports ask me to confirm about their automatic goals. */
  claims?(p: McpPrincipal): Promise<TeamClaim[]>;
  decideClaim?(p: McpPrincipal, userId: string, claimId: string, input: ClaimDecision): Promise<{ claim: ClaimJson; goal: string; report: string }>;
  /** Levels by Goal Code, and the codes in use across the org. */
  policies?(p: McpPrincipal): Promise<{ policies: PolicyJson[]; codes: GoalCodeRow[] }>;
  setPolicy?(p: McpPrincipal, code: string, year: string, tiers: { finalTiers?: TierCriteria | null; cadenceTiers?: TierCriteria | null }): Promise<PolicyJson>;
  removePolicy?(p: McpPrincipal, code: string, year: string | null): Promise<boolean>;
  assign(p: McpPrincipal, input: Record<string, unknown>): Promise<Awaited<ReturnType<typeof createAssignedGoal>>>;
}

const actorOf = (p: McpPrincipal): ManagerActor => ({
  orgId: p.orgId,
  userId: p.userId,
  role: primaryRole(p.user),
  auditExtra: { via: "mcp" },
});

export const mongoMcpManagerActions: McpManagerActions = {
  async approvals(p) {
    assertTeamAccess(p);
    return listPendingApprovals(p);
  },
  async toGrade(p) {
    assertTeamAccess(p);
    return listDelegatedQueue(p);
  },
  async disputes(p) {
    assertTeamAccess(p);
    return listDisputedGrades(p);
  },
  async decide(p, userId, goalId, input) {
    const target = await resolveTeamReport(p, userId, { write: true });
    const out = await decideApproval(actorOf(p), target, goalId, input);
    return { ...out, report: target.displayName };
  },
  async currentGrade(p, userId, goalId) {
    const target = await resolveTeamReport(p, userId);
    return currentVerdictToJson((await listManagerVerdictHistory(p.orgId, target._id, goalId)).current);
  },
  async grade(p, userId, goalId, input) {
    const target = await resolveTeamReport(p, userId, { write: true });
    const out = await setGoalVerdict(actorOf(p), target, goalId, input);
    return { ...out, report: target.displayName };
  },
  async notes(p, userId) {
    const target = await resolveTeamReport(p, userId);
    return { report: target.displayName, notes: await loadReportNotes(actorOf(p), userId) };
  },
  async saveNote(p, userId, noteId, input) {
    const target = await resolveTeamReport(p, userId, { write: true });
    return { report: target.displayName, note: await saveReportNote(actorOf(p), userId, noteId, input) };
  },
  async removeNote(p, userId, noteId) {
    const target = await resolveTeamReport(p, userId, { write: true });
    await removeReportNote(actorOf(p), userId, noteId);
    return { report: target.displayName };
  },
  async sharedGoals(p) {
    assertTeamAccess(p);
    return createdSharedGoals(p.orgId, p.userId);
  },
  async archiveSharedGoal(p, id) {
    assertTeamAccess(p, { write: true });
    const goal = await archiveAssignedGoal(actorOf(p), id);
    return { title: goal.title, people: goal.assigneeIds.length };
  },
  async claims(p) {
    assertTeamAccess(p);
    return listTeamClaims(p);
  },
  async decideClaim(p, userId, claimId, input) {
    const target = await resolveTeamReport(p, userId, { write: true });
    return { ...(await decideClaim(actorOf(p), target, claimId, input)), report: target.displayName };
  },
  async policies(p) {
    assertTeamAccess(p);
    const [policies, codes] = await Promise.all([listPolicies(p.orgId), listGoalCodes(p.orgId)]);
    return { policies, codes };
  },
  async setPolicy(p, code, year, tiers) {
    assertTeamAccess(p, { write: true });
    return setPolicy(actorOf(p), code, { ...tiers, cycleKey: year });
  },
  async removePolicy(p, code, year) {
    assertTeamAccess(p, { write: true });
    return removePolicy(actorOf(p), code, year);
  },
  async people(p) {
    assertTeamAccess(p);
    return listAssignablePeople(p.orgId);
  },
  async assign(p, input) {
    assertTeamAccess(p, { write: true });
    return createAssignedGoal(actorOf(p), input);
  },
};
