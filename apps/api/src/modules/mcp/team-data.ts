/**
 * The reads behind the manager tools: the website's own manager services,
 * for the signed-in manager's direct reports. A `User` passed in here has
 * already been through `resolveTeamReport` or came from `reports`.
 */

import type { User } from "../../db/types.js";
import { getUsersCollection } from "../../db/collections.js";
import { currentVerdictToJson, listManagerVerdictHistory } from "../../lib/manager-verdicts.js";
import { primaryRole } from "../../lib/user-roles.js";
import { listTeamClaims, type TeamClaim } from "../goal-claims/service.js";
import { readEvidenceFile } from "../goal-evidence/files.js";
import { listPendingApprovals } from "../manager/actions.js";
import { computeGoalDetail, computeGoalHealth, findDirectReports } from "../manager/controller.js";
import { computeDeliverables, type GoalDeliverables } from "../manager/deliverables-data.js";
import type { FindOrgUser } from "../manager/resolve-report.js";
import { loadReportSnapshots, loadTeamGradingProgress } from "../manager/surfaces-controller.js";
import type { McpPrincipal } from "./tokens.js";

export type TeamHealth = Awaited<ReturnType<typeof computeGoalHealth>>;
export type TeamGoalDetail = Awaited<ReturnType<typeof computeGoalDetail>>;
export type EvidenceFileBytes = NonNullable<Awaited<ReturnType<typeof readEvidenceFile>>>;
export type TeamGradingProgress = Awaited<ReturnType<typeof loadTeamGradingProgress>>;
export type ReportTrend = Awaited<ReturnType<typeof loadReportSnapshots>>["series"];

/** The manager grade on file, and every one before it, oldest first. */
export interface Grades {
  current: ReturnType<typeof currentVerdictToJson>;
  history: Awaited<ReturnType<typeof listManagerVerdictHistory>>["history"];
}

/** A tracker waiting for this manager's approval. */
export interface PendingApproval {
  user: { id: string; displayName: string };
  goal: { id: string; title: string };
  submittedAt: number | null;
}

export interface TeamData {
  findUser: FindOrgUser;
  /** The manager's active direct reports, by name. */
  reports(p: McpPrincipal): Promise<User[]>;
  health(p: McpPrincipal, report: User): Promise<TeamHealth>;
  goalDetail(p: McpPrincipal, report: User, goalId: string): Promise<TeamGoalDetail>;
  /** What they handed in for a goal, period by period. */
  deliverables(p: McpPrincipal, report: User, goalId: string): Promise<GoalDeliverables>;
  /** One of their files with its bytes; null when they have no such file. */
  file(p: McpPrincipal, report: User, fileId: string): Promise<EvidenceFileBytes | null>;
  gradeHistory(p: McpPrincipal, report: User, goalId: string): Promise<Grades>;
  trend(p: McpPrincipal, report: User, weeks: number): Promise<ReportTrend>;
  gradingProgress(p: McpPrincipal): Promise<TeamGradingProgress>;
  pendingApprovals(p: McpPrincipal): Promise<PendingApproval[]>;
  /** What my reports ask me to confirm. */
  claims?(p: McpPrincipal): Promise<TeamClaim[]>;
}

const sessionOf = (p: McpPrincipal) => ({ orgId: p.orgId, userId: p.userId, role: primaryRole(p.user) });

export const mongoTeamData: TeamData = {
  findUser: (query) => getUsersCollection().then((c) => c.findOne(query)),
  reports: (p) => findDirectReports(p.orgId, p.userId),
  health: (p, report) => computeGoalHealth(p.orgId, report, p.userId),
  goalDetail: (p, report, goalId) => computeGoalDetail(p.orgId, report, goalId),
  deliverables: (p, report, goalId) => computeDeliverables(p.orgId, report, goalId),
  file: (p, report, fileId) => readEvidenceFile(p.orgId, report._id, fileId),
  async gradeHistory(p, report, goalId) {
    const { current, history } = await listManagerVerdictHistory(p.orgId, report._id, goalId);
    return { current: currentVerdictToJson(current), history };
  },
  trend: (p, report, weeks) =>
    loadReportSnapshots(sessionOf(p), report._id.toHexString(), weeks).then((r) => r.series),
  gradingProgress: (p) => loadTeamGradingProgress(sessionOf(p)),
  claims: (p) => listTeamClaims({ orgId: p.orgId, userId: p.userId }),
  pendingApprovals: (p) => listPendingApprovals({ orgId: p.orgId, userId: p.userId }),
};
