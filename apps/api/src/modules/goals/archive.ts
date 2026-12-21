/**
 * Freeze an outgoing goal tree into `goal_cycles` (Past cycles), with a
 * per-goal report card of the grades that exist right now. Shared by the
 * Goals page's replace-import (PUT /goals with archiveCurrent) and the MCP
 * import_goals tool. Best-effort: never throws, because the replace it
 * follows has already succeeded. Keeps the newest 10 archives per user.
 */

import type { ObjectId } from "mongodb";
import {
  getGoalCyclesCollection,
  getGoalTierVerdictsCollection,
  getManagerGoalVerdictsCollection,
} from "../../db/collections.js";
import {
  WHOLE_GOAL_TIER_KEY,
  type GoalCycleReportRow,
  type GoalL1,
  type UserRole,
} from "../../db/types.js";
import { writeAudit } from "../../lib/audit.js";

export interface ArchiveScope {
  orgId: ObjectId;
  userId: ObjectId;
  role: UserRole;
}

/** True when the archive was written. */
export async function archiveGoalTree(
  scope: ArchiveScope,
  l1s: GoalL1[],
  label: string,
  now: Date,
  auditMeta: { ip?: string | null; ua?: string | null; via?: string } = {},
): Promise<boolean> {
  try {
    const cycles = await getGoalCyclesCollection();
    const l2Count = l1s.reduce((s, l1) => s + (l1.l2s?.length ?? 0), 0);
    const report = await buildCycleReport(scope.orgId, scope.userId, l1s);
    const archiveDoc = {
      orgId: scope.orgId,
      userId: scope.userId,
      label,
      tree: { l1s },
      ...(report ? { report } : {}),
      l1Count: l1s.length,
      l2Count,
      archivedAt: now,
    };
    await cycles.insertOne(archiveDoc as Parameters<typeof cycles.insertOne>[0]);
    const stale = await cycles
      .find(
        { orgId: scope.orgId, userId: scope.userId },
        { projection: { _id: 1 }, sort: { archivedAt: -1 }, skip: 10 },
      )
      .toArray();
    if (stale.length > 0) {
      await cycles.deleteMany({ _id: { $in: stale.map((d) => d._id) } });
    }
    const { via, ...net } = auditMeta;
    await writeAudit({
      orgId: scope.orgId,
      actorUserId: scope.userId,
      actorRole: scope.role,
      action: "goals.cycle_archived",
      targetType: "goal_cycle",
      targetId: label,
      after: { l1Count: l1s.length, l2Count, ...(via ? { via } : {}) },
      ...net,
    });
    return true;
  } catch {
    // Archive failure is logged via audit absence only; the replace
    // itself already succeeded.
    return false;
  }
}

/**
 * F2 v2 — the frozen report card. Joins the outgoing tree's goal ids
 * against the verdicts that exist RIGHT NOW, before the replace makes
 * them last cycle's orphans: the manager's verdict wins (it's the
 * review of record), else the latest whole-goal AI tier. Returns null
 * when nothing was ever graded (and on any error — an archive must
 * never fail because its report enrichment did).
 */
async function buildCycleReport(
  orgId: ObjectId,
  userId: ObjectId,
  l1s: GoalL1[],
): Promise<Record<string, GoalCycleReportRow> | null> {
  try {
    const goalIds: string[] = [];
    for (const l1 of l1s) {
      if (l1.id) goalIds.push(l1.id);
      for (const l2 of l1.l2s ?? []) if (l2.id) goalIds.push(l2.id);
    }
    if (goalIds.length === 0) return null;

    const report: Record<string, GoalCycleReportRow> = {};
    const aiVerdicts = await getGoalTierVerdictsCollection();
    for await (const v of aiVerdicts.find({
      orgId,
      userId,
      goalId: { $in: goalIds },
      periodKey: WHOLE_GOAL_TIER_KEY,
    })) {
      report[v.goalId] = {
        tier: v.verdict.tier,
        source: "ai",
        gradedAt: v.gradedAt,
        note: null,
      };
    }
    // Manager rows second — they overwrite the AI row for the same goal.
    const managerVerdicts = await getManagerGoalVerdictsCollection();
    for await (const v of managerVerdicts.find({
      orgId,
      subjectUserId: userId,
      goalId: { $in: goalIds },
    })) {
      report[v.goalId] = {
        tier: v.tier,
        source: "manager",
        gradedAt: v.gradedAt,
        note: v.note || null,
      };
    }
    return Object.keys(report).length > 0 ? report : null;
  } catch {
    return null;
  }
}

