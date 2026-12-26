/**
 * The reads behind the MCP tools, as one swappable object. Production
 * uses Mongo (`mongoMcpData`); tests hand `createMcpServer` a stub, so the
 * tool layer is exercised without a database.
 *
 * Every read is scoped to the principal's (orgId, userId) — a token can
 * only ever see its own user's data. The one exception is `team`, a
 * manager's own direct reports, gated by team-access.ts.
 */

import type { ClaimJson } from "../goal-claims/claims.js";
import { listMyClaims } from "../goal-claims/service.js";
import { ObjectId } from "mongodb";
import { isAssignedGoalId, uniqueGoalIds } from "@espace-devhub/shared/goal-specs";
import {
  getEvidenceCollection,
  getGoalContextCollection,
  getGoalCyclesCollection,
  getGoalInputsCollection,
  getGoalSpecsCollection,
  getGoalsCollection,
  getGuidedProgressCollection,
  getIntegrationsCollection,
  getManagerReportNotesCollection,
  getNotificationsCollection,
  getSnapshotsCollection,
} from "../../db/collections.js";
import type { GoalL1, GuidedProgress } from "../../db/types.js";
import {
  assignedSpecRecordFor,
  listActiveAssignedFor,
  stripAssigned,
  syntheticAssignedL1,
} from "../../lib/assigned-goals.js";
import { readNotificationPrefs, type ResolvedNotificationPrefs } from "../../lib/notifications.js";
import { asMini, listMyManagerNotes, type NotesCollection } from "../manager/report-surfaces.js";
import { listMyReviewPackets } from "../review-packets/controller.js";
import { listEvidenceFiles } from "../goal-evidence/files.js";
import { scorecardPartIds } from "../manager/goal-health.js";
import { computeGoalDetail, computeGoalHealth } from "../manager/controller.js";
import { loadCorrelation } from "../github-links/controller.js";
import type { CorrelationGoal } from "../github-links/correlation.js";
import {
  ackToJson,
  currentVerdictToJson,
  listManagerVerdictHistory,
  listManagerVerdictsForSubject,
  verdictPeriodKey,
} from "../../lib/manager-verdicts.js";
import type { CycleArchiveView } from "./analysis.js";
import { mongoTeamData, type TeamData } from "./team-data.js";
import { loadRecentWork, type RecentWork } from "./recent-work.js";
import type { McpPrincipal } from "./tokens.js";

/** Whose data it is: all most reads need of a principal, so the website can use them too. */
export type DataOwner = Pick<McpPrincipal, "orgId" | "userId" | "user">;

export type GoalHealth = Awaited<ReturnType<typeof computeGoalHealth>>;
export type GoalDetail = Awaited<ReturnType<typeof computeGoalDetail>>;

export interface MyGradesView {
  grades: Array<{
    goalId: string;
    tier: string;
    note: string;
    gradedBy: string | null;
    gradedAt: string;
    periodKey: string;
    eventId: string | null;
    ack: unknown;
  }>;
  history: unknown[] | null;
  current: unknown;
}

export interface RawEntry {
  id: string;
  ts: number;
  value: unknown;
  note: string | null;
  source: string;
  /** Which goal id it is saved under: a scorecard's entries sit under its parts' ids. */
  goalId?: string;
}

/** A file attached to a goal on the website. */
export interface GoalFile {
  name: string;
  periodKey: string | null;
}

export interface GoalTreeView {
  l1s: GoalL1[];
  /** The synthetic "Shared goals" L1 (0 or 1 element). */
  assigned: GoalL1[];
  updatedAt: string | null;
}

export interface EvidenceView {
  id: string;
  kind: string;
  ref: string;
  title: string;
  date: string;
  impact: string;
  /** Goals it supports; absent = not matched yet, empty = none. */
  goalIds?: string[];
  starredAt: string;
}

/** A connected provider, without anything secret. */
export interface IntegrationView {
  providerId: string;
  account: string | null;
  connectedAt: string;
  lastUsedAt: string | null;
  lastError: string | null;
}

export type GuidedView = Pick<GuidedProgress, "tools" | "skipped" | "plan">;

export interface SnapshotView {
  week: string;
  capturedAt: string;
  capturedBy: string;
  partial: boolean;
  metrics: { merged: number; reviews: number; turnaround: number; linkage: number; rounds: number };
  note: string;
  goalReadings: Record<string, unknown>;
}

export interface NotificationView {
  id: string;
  kind: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

export interface CycleView {
  id: string;
  label: string;
  l1Count: number;
  l2Count: number;
  archivedAt: string;
}

export type ManagerNoteView = Awaited<ReturnType<typeof listMyManagerNotes>>["notes"][number];
export type ReviewPacketView = Awaited<ReturnType<typeof listMyReviewPackets>>[number];

export interface McpData {
  goalTree(p: DataOwner): Promise<GoalTreeView>;
  goalHealth(p: DataOwner): Promise<GoalHealth>;
  goalDetail(p: DataOwner, goalId: string): Promise<GoalDetail>;
  /** Raw tracker spec for a goal (own or shared), or null. */
  goalSpec(p: DataOwner, goalId: string): Promise<Record<string, unknown> | null>;
  /** A goal's logged entries, newest first (ts in epoch ms). A scorecard's are its parts' entries. */
  goalInputs(p: DataOwner, goalId: string, limit: number): Promise<RawEntry[]>;
  goalFiles(p: DataOwner, goalId: string): Promise<GoalFile[]>;
  /** The user's answers to a goal's context questions. */
  goalContextAnswers(p: DataOwner, goalId: string): Promise<Record<string, unknown>>;
  listEvidence(p: DataOwner, limit: number): Promise<EvidenceView[]>;
  /** Manager grades on my goals, with my acknowledgement; one goal adds its history. */
  myGrades?(p: McpPrincipal, goalId: string | null): Promise<MyGradesView>;
  /** Plan periods published to GitHub, joined with readings and grades. */
  githubStatus?(p: McpPrincipal, goalId: string | null): Promise<CorrelationGoal[]>;
  /** Pull requests I merged since a date, from my connected GitHub and GitLab. */
  recentWork?(p: McpPrincipal, since: Date): Promise<RecentWork>;
  listSnapshots(p: McpPrincipal, limit: number): Promise<SnapshotView[]>;
  listNotifications(p: McpPrincipal, unreadOnly: boolean, limit: number): Promise<NotificationView[]>;
  countUnreadNotifications(p: McpPrincipal): Promise<number>;
  listPastCycles(p: McpPrincipal): Promise<CycleView[]>;
  /** What the user said about their automatic goals for their manager to confirm, newest first. */
  claims?(p: DataOwner, goalId?: string): Promise<ClaimJson[]>;
  /** One archived cycle with its tree and report card; the newest when id is null. */
  pastCycle(p: McpPrincipal, id: string | null): Promise<CycleArchiveView | null>;
  /** The user's connected providers. */
  integrations?(p: McpPrincipal): Promise<IntegrationView[]>;
  /** 1:1 notes my manager shared with me, newest first. */
  managerNotes?(p: DataOwner): Promise<ManagerNoteView[]>;
  /** Review packets I sent, newest first. */
  reviewPackets?(p: DataOwner): Promise<ReviewPacketView[]>;
  /** What I am notified about. */
  notificationPrefs?(p: DataOwner): Promise<ResolvedNotificationPrefs>;
  /** What the guided processes remember about the user. */
  guided?(p: DataOwner): Promise<GuidedView>;
  /** A manager's reads over their direct reports (manager-read-tools.ts). */
  team?: TeamData;
}

const scopeOf = (p: DataOwner) => ({ orgId: p.orgId, userId: p.userId });

export const mongoMcpData: McpData = {
  team: mongoTeamData,

  async goalTree(p) {
    const tree = await getGoalsCollection().then((c) => c.findOne(scopeOf(p)));
    const root = syntheticAssignedL1(await listActiveAssignedFor(p.orgId, p.userId));
    return {
      l1s: tree ? uniqueGoalIds(stripAssigned(tree.l1s)) : [],
      assigned: root ? [root] : [],
      updatedAt: tree ? tree.updatedAt.toISOString() : null,
    };
  },

  goalHealth(p) {
    return computeGoalHealth(p.orgId, p.user, p.userId, { periods: true });
  },

  goalDetail(p, goalId) {
    return computeGoalDetail(p.orgId, p.user, goalId, { asOwner: true });
  },

  async goalSpec(p, goalId) {
    if (isAssignedGoalId(goalId)) {
      return (await assignedSpecRecordFor(p.orgId, p.userId, goalId))?.spec ?? null;
    }
    const doc = await getGoalSpecsCollection().then((c) => c.findOne({ ...scopeOf(p), goalId }));
    return doc?.spec ?? null;
  },

  async goalInputs(p, goalId, limit) {
    const ids = [goalId, ...scorecardPartIds(await this.goalSpec(p, goalId), goalId)];
    const rows = await getGoalInputsCollection().then((c) =>
      c.find({ ...scopeOf(p), goalId: { $in: ids } }).sort({ ts: -1, _id: -1 }).limit(limit).toArray(),
    );
    return rows.map((r) => ({
      id: r._id.toHexString(),
      ts: r.ts instanceof Date ? r.ts.getTime() : new Date(r.ts as unknown as string).getTime(),
      value: r.value,
      note: r.note ?? null,
      source: r.source,
      goalId: r.goalId,
    }));
  },

  goalFiles(p, goalId) {
    return listEvidenceFiles(p.orgId, p.userId, goalId);
  },

  async goalContextAnswers(p, goalId) {
    const doc = await getGoalContextCollection().then((c) => c.findOne({ ...scopeOf(p), goalId }));
    return (doc?.answers as Record<string, unknown> | undefined) ?? {};
  },

  async myGrades(p, goalId) {
    const rows = await listManagerVerdictsForSubject(p.orgId, p.userId);
    const grades = rows
      .filter((v) => goalId === null || v.goalId === goalId)
      .map((v) => ({
        goalId: v.goalId,
        tier: v.tier,
        note: v.note,
        gradedBy: v.gradedByName ?? null,
        gradedAt: v.gradedAt.toISOString(),
        periodKey: verdictPeriodKey(v),
        eventId: v.eventId ? v.eventId.toHexString() : null,
        ack: ackToJson(v.ack),
      }));
    if (goalId === null) return { grades, history: null, current: null };
    const { current, history } = await listManagerVerdictHistory(p.orgId, p.userId, goalId);
    return { grades, history: history as unknown[], current: currentVerdictToJson(current) };
  },

  async githubStatus(p, goalId) {
    return loadCorrelation(p.orgId, p.userId, goalId ?? undefined);
  },

  async listEvidence(p, limit) {
    const rows = await getEvidenceCollection().then((c) =>
      c.find(scopeOf(p)).sort({ starredAt: -1 }).limit(limit).toArray(),
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      ref: r.ref,
      title: r.title,
      date: r.date,
      impact: r.impact,
      ...(r.goalIds ? { goalIds: r.goalIds } : {}),
      starredAt: r.starredAt.toISOString(),
    }));
  },

  recentWork(p, since) {
    return loadRecentWork({ ...scopeOf(p), engagement: p.user.engagement }, since);
  },

  async integrations(p) {
    const rows = await getIntegrationsCollection().then((c) => c.find(scopeOf(p)).toArray());
    return rows
      .filter((r) => r.encryptedToken || r.encryptedApiToken)
      .map((r) => ({
        providerId: r.providerId,
        account: r.username || r.email || null,
        connectedAt: r.connectedAt.toISOString(),
        lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
        lastError: r.lastError,
      }));
  },

  async managerNotes(p) {
    const notes = asMini<NotesCollection>(await getManagerReportNotesCollection());
    return (await listMyManagerNotes(p, { notes })).notes;
  },

  reviewPackets(p) {
    return listMyReviewPackets(p.orgId, p.userId);
  },

  notificationPrefs(p) {
    return readNotificationPrefs(p.orgId, p.userId);
  },

  claims(p, goalId) {
    return listMyClaims(p.orgId, p.userId, goalId);
  },

  async guided(p) {
    const doc = await getGuidedProgressCollection().then((c) => c.findOne(scopeOf(p)));
    return { tools: doc?.tools, skipped: doc?.skipped, plan: doc?.plan };
  },

  async listSnapshots(p, limit) {
    const rows = await getSnapshotsCollection().then((c) =>
      c.find(scopeOf(p)).sort({ week: -1 }).limit(limit).toArray(),
    );
    return rows.map((r) => ({
      week: r.week,
      capturedAt: r.capturedAt.toISOString(),
      capturedBy: String(r.capturedBy),
      partial: Boolean(r.partial),
      metrics: {
        merged: r.merged,
        reviews: r.reviews,
        turnaround: r.turnaround,
        linkage: r.linkage,
        rounds: r.rounds,
      },
      note: r.note,
      goalReadings: r.goalReadings ?? {},
    }));
  },

  async listNotifications(p, unreadOnly, limit) {
    const rows = await getNotificationsCollection().then((c) =>
      c
        .find({ ...scopeOf(p), ...(unreadOnly ? { readAt: null } : {}) })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray(),
    );
    return rows.map((r) => ({
      id: r._id.toHexString(),
      kind: r.kind,
      title: r.title,
      body: r.body,
      createdAt: r.createdAt.toISOString(),
      read: r.readAt !== null,
    }));
  },

  countUnreadNotifications(p) {
    return getNotificationsCollection().then((c) =>
      c.countDocuments({ ...scopeOf(p), readAt: null }),
    );
  },

  async listPastCycles(p) {
    const rows = await getGoalCyclesCollection().then((c) =>
      c
        .find(scopeOf(p), { projection: { tree: 0, report: 0 }, sort: { archivedAt: -1 }, limit: 10 })
        .toArray(),
    );
    return rows.map((r) => ({
      id: r._id.toHexString(),
      label: r.label,
      l1Count: r.l1Count,
      l2Count: r.l2Count,
      archivedAt: r.archivedAt.toISOString(),
    }));
  },

  async pastCycle(p, id) {
    if (id !== null && !ObjectId.isValid(id)) return null;
    const coll = await getGoalCyclesCollection();
    const row = id
      ? await coll.findOne({ ...scopeOf(p), _id: new ObjectId(id) })
      : await coll.findOne(scopeOf(p), { sort: { archivedAt: -1 } });
    if (!row) return null;
    return {
      id: row._id.toHexString(),
      label: row.label,
      archivedAt: row.archivedAt.toISOString(),
      l1s: row.tree?.l1s ?? [],
      report: row.report ?? null,
    };
  },
};
