/**
 * Manager controller — a manager's read surface over their direct
 * reports. Every query is scoped to `managerId === session.userId`
 * inside the session's org, so a manager only ever sees the people who
 * report to them (never the whole org — that's admin's job).
 *
 * See routes.ts for the endpoint list.
 *
 * Gated by `requireCapability(manager.team.view)` in routes.ts; the
 * controllers assume that passed and apply the managerId + orgId
 * boundary (./resolve-report.ts). Every mutation writes an audit row.
 */

import type { NextFunction, Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { networkMeta } from "../../lib/audit.js";
import {
  assignedSpecRecordFor,
  effectiveSpecDocs,
  withAssignedTree,
} from "../../lib/assigned-goals.js";
import {
  assignedGoalId,
  isAssignedGoalId,
  GOAL_STATUS as SHARED_STATUS,
  SEVERITY as SHARED_SEVERITY,
  isMeasurable as sharedIsMeasurable,
  isReplacedPlanEntry,
  isScorecard,
  isSingleRecordWidget,
  goalNeeds,
  specCadence,
} from "@espace-devhub/shared/goal-specs";
import {
  getAssignedGoalsCollection,
  getGoalContextCollection,
  getGoalInputsCollection,
  getGoalLocksCollection,
  getGoalSpecsCollection,
  getNotificationsCollection,
  getGoalTierVerdictsCollection,
  getGoalsCollection,
  getReviewPacketsCollection,
  getUsersCollection,
} from "../../db/collections.js";
import type {
  ContextAnswer,
  User,
  UserRole,
  GoalSpecRecord,
} from "../../db/types.js";
import { WHOLE_GOAL_TIER_KEY } from "../../db/types.js";
import {
  ackToJson,
  currentVerdictToJson,
  getManagerVerdictMap,
  listManagerVerdictHistory,
} from "../../lib/manager-verdicts.js";
import { primaryRole } from "../../lib/user-roles.js";
import { HttpError } from "../../middleware/error-handler.js";
import {
  contextComplete,
  delegatedJudge,
  displayedVerdict,
  deriveStatus,
  goalReadiness,
  locksByGoalId,
  specKindLabel,
  readingSource,
  scorecardPartIds,
  trackerStartedAt,
  sharedGoalStatus,
  type GoalPeriod,
  specVariant,
  type GoalStatusKey,
} from "./goal-health.js";
import { readEvidenceFile } from "../goal-evidence/files.js";
import { openFile } from "../mcp/open-file.js";
import { computeDeliverables } from "./deliverables-data.js";
import {
  decideApproval,
  listDelegatedQueue,
  listPendingApprovals,
  setGoalVerdict,
  type ApprovalDecisionInput,
  type ManagerActor,
} from "./actions.js";
import { buildGoalDetail } from "./goal-detail.js";
import { latestReadingMap } from "../review-packets/packet-access.js";
import { resolveReportFor } from "./resolve-report.js";
import { listGoalCodes, listPolicies, removePolicy, setPolicy } from "./tier-policies.js";
import { decideClaim, listTeamClaims } from "../goal-claims/service.js";

/**
 * What a manager sees per direct report on the roster. Deliberately thin
 * — identity + org-chart context only, no secrets, no performance data
 * (that's the goal-health endpoint).
 */
interface ReportCard {
  id: string;
  displayName: string;
  email: string;
  role: UserRole;
  department: string | null;
  level: string | null;
}

function toReportCard(u: User): ReportCard {
  return {
    id: u._id.toHexString(),
    displayName: u.displayName,
    email: u.email,
    role: primaryRole(u),
    department: u.department ?? null,
    level: u.level ?? null,
  };
}

/** A manager's active direct reports, by name. The roster every team view starts from. */
export async function findDirectReports(orgId: ObjectId, managerId: ObjectId): Promise<User[]> {
  const users = await getUsersCollection();
  return users
    .find({ orgId, managerId, status: { $ne: "disabled" } })
    .sort({ displayName: 1 })
    .toArray();
}

export async function listReportsHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }

    const docs = await findDirectReports(session.orgId, session.userId);

    res.json({ reports: docs.map(toReportCard) });
  } catch (err) {
    next(err);
  }
}

// ─── one report's goal board ─────────────────────────────────────────

interface GoalRow {
  id: string;
  code: string;
  title: string;
  category: string;
  /** 0 to 100, as written in the tree (shared/goal-specs/weights.js). */
  weightage: number;
  /** The shared status key (goal-status.js) — same word the dev sees. */
  status: GoalStatusKey;
  statusLabel: string;
  statusTone: string;
  statusReason: string | null;
  /** Due-so-far windows: logged (or settled) vs due. Null when not windowed. */
  logged: { done: number; due: number; owed: number } | null;
  /** The cadence the windows bucket on ("weekly"…), for "4 of 6 weeks". */
  cadence: string | null;
  readiness: string;
  kindLabel: string | null;
  variant: string | null;
  delegatedJudge: string | null;
  entryCount: number;
  lastActivityAt: string | null;
  /** Headline reading frozen in the report's latest review packet
   *  ("41 merged PRs"), or null. The only number the server has for
   *  AUTO goals — provider metrics are computed client-side (#238). */
  reading: string | null;
  readingAsOf: string | null;
  tier: {
    tier: string;
    confidence: string | null;
    reasoning: string;
    gradedAt: string;
    source: "ai" | "manager";
    gradedByName: string | null;
    /** The report's acknowledgement of a MANAGER grade; null otherwise. */
    ack?: { at: string; disagree: boolean; note: string } | null;
  } | null;
  /**
   * The AI's tier, ALWAYS — `tier` above collapses to the manager
   * verdict once one exists, which makes the two impossible to compare.
   * The manager board's consistency table grades a person's goals
   * against each other by the delta between these two, so the AI's rung
   * has to survive being overridden.
   */
  aiTier: string | null;
  /** What is missing from its setup, in words. Only when asked for, like `periods`. */
  needs?: string[];
  /** Only when asked for (computeGoalHealth's `periods`). */
  periods?: GoalPeriod[] | null;
  /** What an automatic goal's saved readings measure; same condition. */
  source?: { widget: string; labelMode: string | null } | null;
}

interface GoalGroup {
  l1: {
    id: string;
    code: string;
    title: string;
    category: string;
    weightage: number;
  };
  goals: GoalRow[];
}

/**
 * Resolve the target report and enforce the manager boundary — see
 * ./resolve-report.ts (unit-tested) for the rules. 404 (not 403) so the
 * endpoint never reveals whether an arbitrary user id exists.
 */
async function resolveReport(
  req: Request,
): Promise<{ session: NonNullable<Request["session"]>; target: User }> {
  const users = await getUsersCollection();
  const target = await resolveReportFor(req.session, req.params.userId, (q) =>
    users.findOne(q),
  );
  return { session: req.session!, target };
}

/**
 * One report's full board — extracted so the team summary can compute it
 * server-side for every report in one request instead of the browser
 * fanning out N goal-health calls (#238).
 */
/** `periods`: also return each goal's cadence windows and automatic source (the chat cards' timeline). */
export async function computeGoalHealth(
  orgId: ObjectId,
  target: User,
  viewerId?: ObjectId,
  { periods = false }: { periods?: boolean } = {},
) {
  {
    const scope = { orgId, userId: target._id };

    const [tree, specDocs, ctxDocs, verdictDocs, activity, managerVerdictMap] =
      await Promise.all([
        // Shared goals assigned to this report ride along, so their line
        // manager sees (and can grade) them on the board.
        getGoalsCollection()
          .then((c) => c.findOne(scope))
          .then((t) => withAssignedTree(orgId, target._id, t)),
        getGoalSpecsCollection()
          .then((c) => c.find(scope).toArray())
          .then(
            async (docs) =>
              (await effectiveSpecDocs(orgId, target._id, docs)) as typeof docs,
          ),
        getGoalContextCollection().then((c) => c.find(scope).toArray()),
        // Whole-goal verdicts only — per-window verdicts (a single quarter
        // graded on its own) now live in this same collection, and a manager
        // summary needs the pooled, whole-goal one, not an arbitrary window's.
        // `$exists: false` also matches rows written before per-window
        // grading existed, which never got a periodKey at all.
        getGoalTierVerdictsCollection().then((c) =>
          c
            .find({
              ...scope,
              $or: [
                { periodKey: WHOLE_GOAL_TIER_KEY },
                { periodKey: { $exists: false } },
              ],
            })
            .toArray(),
        ),
        getGoalInputsCollection().then((c) =>
          c
            .aggregate<{
              _id: string;
              count: number;
              lastTs: Date;
              tss: Array<{ ts: Date | number; periodKey?: unknown }>;
              firstId: ObjectId;
            }>([
              { $match: scope },
              {
                $group: {
                  _id: "$goalId",
                  count: { $sum: 1 },
                  lastTs: { $max: "$ts" },
                  // Every entry's time — the cadence windows need them to
                  // say which weeks were logged (the shared status model).
                  // A plan's record also names its period, so a replaced plan's
                  // entries can be left out.
                  tss: {
                    $push: {
                      ts: "$ts",
                      periodKey: {
                        $cond: [{ $eq: [{ $type: "$value.values" }, "object"] }, "$value.periodKey", null],
                      },
                    },
                  },
                  firstId: { $min: "$_id" },
                },
              },
            ])
            .toArray(),
        ),
        getManagerVerdictMap(orgId, target._id),
      ]);
    // Facts the shared window model needs beyond the rows above: the
    // report's settle locks ("nothing to report" weeks) and when each
    // tracker started counting — the SAME rule as /goal-spec-meta (row
    // creation, earliest entry, assignment date, approval decision).
    const [lockDoc, assignedDocs, rawSpecRows] = await Promise.all([
      getGoalLocksCollection().then((c) => c.findOne(scope, { projection: { keys: 1 } })),
      getAssignedGoalsCollection().then((c) =>
        c
          .find({ orgId, assigneeIds: target._id }, { projection: { _id: 1, createdAt: 1 } })
          .toArray(),
      ),
      getGoalSpecsCollection().then((c) =>
        c.find(scope, { projection: { _id: 1, goalId: 1, "spec.approval": 1 } }).toArray(),
      ),
    ]);
    const locksByGoal = locksByGoalId(lockDoc?.keys ?? []);
    const firstEntry = new Map(activity.map((x) => [x._id, x.firstId?.getTimestamp() ?? null]));
    const trackerStart = new Map<string, Date>();
    for (const r of rawSpecRows) {
      trackerStart.set(r.goalId, trackerStartedAt(r._id.getTimestamp(), firstEntry.get(r.goalId) ?? null, r.spec));
    }
    for (const d of assignedDocs) {
      const id = assignedGoalId(d._id.toHexString());
      const created = d.createdAt instanceof Date ? d.createdAt : d._id.getTimestamp();
      trackerStart.set(id, trackerStartedAt(created, firstEntry.get(id) ?? null, null));
    }
    const hireDate = target.hireDate instanceof Date ? target.hireDate : null;
    const now = Date.now();
    // Latest review packet: the one server-side source of a real number
    // for AUTO goals (the dev's client froze it at submit time).
    const latestPacket = await getReviewPacketsCollection().then((c) =>
      c.findOne(scope, {
        sort: { submittedAt: -1 },
        projection: { _id: 1, goals: 1, submittedAt: 1, payload: 1, version: 1 },
      }),
    );
    const readingMap = latestReadingMap(latestPacket);
    const readingAsOf = latestPacket?.submittedAt.toISOString() ?? null;

    const specMap = new Map(specDocs.map((s) => [s.goalId, s.spec]));
    const ctxMap = new Map<string, Record<string, ContextAnswer>>(
      ctxDocs.map((c) => [c.goalId, c.answers]),
    );
    const verdictMap = new Map(verdictDocs.map((v) => [v.goalId, v]));
    const activityMap = new Map(activity.map((a) => [a._id, a]));
    const entryTsOf = (id: string, cadence: string | null) =>
      (activityMap.get(id)?.tss ?? [])
        .filter((t) => !isReplacedPlanEntry({ value: { periodKey: t.periodKey, values: {} } }, cadence))
        .map((t) => (t.ts instanceof Date ? t.ts.getTime() : Number(t.ts)))
        .filter((n) => Number.isFinite(n));

    const summary = {
      total: 0,
      graded: 0,
      /** Trackers that exist but can't be logged yet (shared "Needs setup"). */
      needsSetup: 0,
      /** Goals with no tracker at all (shared "No tracker yet"). */
      noTracker: 0,
      delegatedToYou: 0,
      noData: 0,
      auto: 0,
      tracking: 0,
      /** Per shared status key — the same buckets the dev's pages count. */
      byStatus: {} as Record<string, number>,
      /** The report's weakest measured goal, with its reason. */
      worst: null as null | {
        status: string;
        label: string;
        tone: string;
        reason: string | null;
        goalTitle: string;
      },
      /** Newest entry across every goal — "last check-in". */
      lastEntryAt: null as string | null,
      /** Manager grades the report has disagreed with (not yet regraded). */
      openDisputes: 0,
      byTier: { not_achieved: 0, achieved: 0, over_achieved: 0, role_model: 0 },
    };
    const worstRank = (k: string) => {
      const i = SHARED_SEVERITY.indexOf(k as (typeof SHARED_SEVERITY)[number]);
      // Unmeasured states never outrank a measured one for "who needs you".
      return sharedIsMeasurable(k) ? i : SHARED_SEVERITY.length + (i < 0 ? 0 : i);
    };

    const groups: GoalGroup[] = (tree?.l1s ?? []).map((l1) => ({
      l1: {
        id: l1.id,
        code: l1.code,
        title: l1.title,
        category: l1.category,
        weightage: l1.weightage,
      },
      goals: (l1.l2s ?? []).map((l2): GoalRow => {
        const spec = specMap.get(l2.id) ?? null;
        const answers = ctxMap.get(l2.id) ?? {};
        const answered = contextComplete(spec, answers);
        const readiness = goalReadiness(spec, answered);
        const variant = specVariant(spec);
        // A scorecard's entries sit under its parts' ids, never its own.
        const acts = (isScorecard(spec) ? scorecardPartIds(spec, l2.id) : [l2.id])
          .map((id) => activityMap.get(id))
          .filter((a) => a != null);
        const entryCount = acts.reduce((n, a) => n + a.count, 0);
        const lastEntryAt = acts.flatMap((a) => (a.lastTs ? [a.lastTs.toISOString()] : [])).sort().at(-1) ?? null;
        const legacyStatus = deriveStatus(readiness, variant, entryCount > 0);
        const judge = delegatedJudge(spec);
        const mv = managerVerdictMap.get(l2.id) ?? null;
        const aiv = verdictMap.get(l2.id) ?? null;
        const shown = displayedVerdict({ spec, contextComplete: answered, manager: mv, ai: aiv });
        const shared = sharedGoalStatus({
          spec,
          readiness,
          entryTs: entryTsOf(l2.id, specCadence(spec)),
          lockedKeys: locksByGoal.get(l2.id) ?? new Set(),
          createdAt: trackerStart.get(l2.id) ?? null,
          hireDate,
          tier: shown ? (shown.source === "manager" ? shown.verdict.tier : shown.verdict.verdict.tier) : null,
          now,
          parts: {
            goalId: l2.id,
            entryTs: (id) => entryTsOf(id, null),
            lockedKeys: (id) => locksByGoal.get(id) ?? new Set(),
          },
        });
        const status = shared.status;
        // Manager verdict wins over the AI cache wherever a tier shows.
        const tierOut = mv
          ? {
              tier: mv.tier,
              confidence: null,
              reasoning: mv.note,
              gradedAt: mv.gradedAt.toISOString(),
              source: "manager" as const,
              gradedByName: mv.gradedByName,
              ack: ackToJson(mv.ack),
            }
          : shown?.source === "ai"
            ? {
                tier: shown.verdict.verdict.tier,
                confidence: shown.verdict.verdict.confidence,
                reasoning: shown.verdict.verdict.reasoning,
                gradedAt: shown.verdict.gradedAt.toISOString(),
                source: "ai" as const,
                gradedByName: null,
              }
            : null;

        summary.total += 1;
        summary.byStatus[status] = (summary.byStatus[status] ?? 0) + 1;
        if (status === SHARED_STATUS.NEEDS_SETUP) summary.needsSetup += 1;
        if (status === SHARED_STATUS.UNCLASSIFIED) summary.noTracker += 1;
        if (status === SHARED_STATUS.AUTO) summary.auto += 1;
        if (status === SHARED_STATUS.NOT_LOGGED) summary.noData += 1;
        if (legacyStatus === "tracking") summary.tracking += 1;
        if (judge === "manager") summary.delegatedToYou += 1;
        if (mv?.ack?.disagree) summary.openDisputes += 1;
        if (lastEntryAt && (!summary.lastEntryAt || lastEntryAt > summary.lastEntryAt)) summary.lastEntryAt = lastEntryAt;
        if (!summary.worst || worstRank(status) < worstRank(summary.worst.status)) {
          summary.worst = {
            status,
            label: shared.label,
            tone: shared.tone,
            reason: shared.reason,
            goalTitle: l2.title,
          };
        }
        if (tierOut) {
          summary.graded += 1;
          summary.byTier[tierOut.tier] += 1;
        }

        return {
          id: l2.id,
          code: l2.code,
          title: l2.title,
          category: l2.category,
          weightage: l2.weightage,
          status,
          statusLabel: shared.label,
          statusTone: shared.tone,
          statusReason: shared.reason,
          logged: shared.logged,
          cadence: typeof spec?.widget === "string" && isSingleRecordWidget(spec.widget)
            ? null
            : specCadence(spec),
          readiness,
          kindLabel: specKindLabel(spec),
          variant,
          delegatedJudge: judge,
          entryCount,
          lastActivityAt: lastEntryAt,
          reading: readingMap.get(l2.id) ?? null,
          readingAsOf: readingMap.has(l2.id) ? readingAsOf : null,
          tier: tierOut,
          aiTier: aiv ? aiv.verdict.tier : null,
          ...(periods ? { periods: shared.periods, source: readingSource(spec, variant), needs: goalNeeds(spec, { answers }).map((n) => n.text) } : {}),
        };
      }),
    }));

    // The latest packet, and whether the viewing manager has looked at it.
    // "Seen" needs no new field: it's true once the manager read the
    // "packet submitted" notification, or graded any of this report's goals
    // after the packet arrived (they clearly had it open).
    let packet: { id: string; submittedAt: string; state: "new" | "seen" } | null = null;
    if (latestPacket) {
      const submitted = latestPacket.submittedAt;
      let seen = [...managerVerdictMap.values()].some(
        (v) => v.gradedAt instanceof Date && v.gradedAt.getTime() >= submitted.getTime(),
      );
      if (!seen && viewerId) {
        const note = await getNotificationsCollection().then((c) =>
          c.findOne(
            {
              orgId,
              userId: viewerId,
              kind: "review_packet_submitted",
              "data.packetId": latestPacket._id.toHexString(),
            },
            { projection: { readAt: 1 } },
          ),
        );
        seen = Boolean(note?.readAt);
      }
      packet = {
        id: latestPacket._id.toHexString(),
        submittedAt: submitted.toISOString(),
        state: seen ? "seen" : "new",
      };
    }

    return { user: toReportCard(target), summary: { ...summary, packet }, groups };
  }
}

export async function getReportGoalHealthHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { session, target } = await resolveReport(req);
    res.json(await computeGoalHealth(session.orgId, target, session.userId));
  } catch (err) {
    next(err);
  }
}

/**
 * GET /manager/team-summary — every direct report's goal-health summary
 * in one round trip (the board `groups` are omitted; the team page only
 * needs the counts). Same managerId scoping as /reports.
 */
export async function getTeamSummaryHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const reports = await findDirectReports(session.orgId, session.userId);
    const health = await Promise.all(
      reports.map((u) => computeGoalHealth(session.orgId, u, session.userId)),
    );
    res.json({
      reports: health.map((h) => ({ id: h.user.id, summary: h.summary })),
    });
  } catch (err) {
    next(err);
  }
}

// ─── one goal's read-only review detail (for the grading drawer) ─────

/**
 * Full read-only projection of a single goal: its definition + tier
 * criteria, the engineer's logged evidence, and the AI verdict. Feeds the
 * manager's read-only GoalWidget view while grading. Boundary-scoped via
 * resolveReport, same as every other manager read.
 */
export async function getReportGoalDetailHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { session, target } = await resolveReport(req);
    const detail = await computeGoalDetail(session.orgId, target, String(req.params.goalId));
    res.json({ user: toReportCard(target), ...detail });
  } catch (err) {
    next(err);
  }
}

/** GET /manager/reports/:userId/goals/:goalId/deliverables — what they handed in, period by period. */
export async function getReportDeliverablesHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { session, target } = await resolveReport(req);
    const result = await computeDeliverables(session.orgId, target, String(req.params.goalId));
    res.json({ user: toReportCard(target), ...result });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /manager/reports/:userId/files/:fileId/text — the words in a Word or Excel
 * file, which a browser can't show. It stays between the server and the manager: no AI reads it here.
 */
export async function getReportFileTextHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { session, target } = await resolveReport(req);
    const found = await readEvidenceFile(session.orgId, target._id, String(req.params.fileId));
    if (!found) throw new HttpError(404, "not_found", "That file doesn't exist.");
    const { text = null } = await openFile(found.file, found.bytes);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ text });
  } catch (err) {
    next(err);
  }
}

/**
 * One goal's read-only projection for `target` — its definition, tier
 * criteria, logged entries and verdicts. Shared by the manager's grading
 * drawer and the MCP `get_goal` tool (where target is the caller).
 * Throws 404 when the goal is not in the target's tree.
 */
/** `asOwner`: the person is reading their own goal, not a manager reading a report's. */
export async function computeGoalDetail(
  orgId: ObjectId,
  target: User,
  goalId: string,
  { asOwner = false }: { asOwner?: boolean } = {},
) {
  const scope = { orgId, userId: target._id };

  const [tree, specDoc, aiDoc, managerVerdictMap, inputs, totalEntryCount] =
    await Promise.all([
      getGoalsCollection()
        .then((c) => c.findOne(scope))
        .then((t) => withAssignedTree(orgId, target._id, t)),
      isAssignedGoalId(goalId)
        ? (assignedSpecRecordFor(
            orgId,
            target._id,
            String(goalId),
          ) as Promise<GoalSpecRecord | null>)
        : getGoalSpecsCollection().then((c) => c.findOne({ ...scope, goalId })),
      // Whole-goal verdict only — see the identical guard in
      // getReportGoalHealthHandler above. Without the periodKey filter,
      // `findOne` on a collection that can now hold multiple rows per
      // goalId (whole-goal + per-window) returns an ARBITRARY match.
      getGoalTierVerdictsCollection().then((c) =>
        c.findOne({
          ...scope,
          goalId,
          $or: [
            { periodKey: WHOLE_GOAL_TIER_KEY },
            { periodKey: { $exists: false } },
          ],
        }),
      ),
      getManagerVerdictMap(orgId, target._id),
      getGoalInputsCollection().then((c) =>
        c.find({ ...scope, goalId }).sort({ ts: -1 }).limit(12).toArray(),
      ),
      getGoalInputsCollection().then((c) =>
        c.countDocuments({ ...scope, goalId }),
      ),
    ]);
  // Every entry's time + value (bounded) — the drawer groups readings per
  // cadence window instead of listing each click.
  const allEntries = await getGoalInputsCollection().then((c) =>
    c
      .find({ ...scope, goalId }, { projection: { ts: 1, value: 1 } })
      .sort({ ts: -1 })
      .limit(2000)
      .toArray(),
  );

  // Locate the L2 goal and its parent L1 in the report's tree.
  let l2: { id: string; code: string; title: string; category: string } | null =
    null;
  let l1: { id: string; code: string; title: string; category: string } | null =
    null;
  let rubric: string | null = null;
  for (const g1 of tree?.l1s ?? []) {
    const found = (g1.l2s ?? []).find((x) => x.id === goalId);
    if (found) {
      rubric = (found.rubric || "").trim() || (g1.rubric || "").trim() || null;
      l2 = {
        id: found.id,
        code: found.code,
        title: found.title,
        category: found.category,
      };
      l1 = {
        id: g1.id,
        code: g1.code,
        title: g1.title,
        category: g1.category,
      };
      break;
    }
  }
  if (!l2) {
    throw new HttpError(404, "not_found", "No such goal for this report.");
  }

  const mv = managerVerdictMap.get(goalId) ?? null;
  const spec = specDoc?.spec ?? null;
  const answers = asOwner
    ? await getGoalContextCollection().then((c) => c.findOne({ ...scope, goalId }))
    : null;

  const detail = buildGoalDetail({
    l2,
    l1,
    spec,
    aiVerdict: aiDoc ? { verdict: aiDoc.verdict, gradedAt: aiDoc.gradedAt } : null,
    managerVerdict: mv
      ? {
          tier: mv.tier,
          note: mv.note,
          gradedByName: mv.gradedByName,
          gradedAt: mv.gradedAt,
          ack: mv.ack ?? null,
        }
      : null,
    inputs,
    totalEntryCount,
    allEntries,
    rubric,
    owner: asOwner ? { contextComplete: contextComplete(spec, answers?.answers ?? {}) } : undefined,
  });

  return detail;
}

// ─── grade a report's goal (./actions.ts) ────────────────────────────

/** The session behind a manager route, as the actor the services take. */
function actorOf(req: Request): ManagerActor {
  const session = req.session;
  if (!session) {
    throw new HttpError(401, "unauthenticated", "Login required.");
  }
  return {
    orgId: session.orgId,
    userId: session.userId,
    role: session.role,
    ...networkMeta(req),
  };
}

export async function putGoalVerdictHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { target } = await resolveReport(req);
    const { unchanged, verdict } = await setGoalVerdict(
      actorOf(req),
      target,
      String(req.params.goalId ?? ""),
      (req.body ?? {}) as { tier: unknown; note?: unknown; periodKey?: unknown },
    );
    res.json({
      ok: true,
      ...(unchanged ? { unchanged: true } : {}),
      // The grade event on file — the web posts it to a linked GitHub issue.
      eventId: verdict.eventId,
      verdict,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /manager/reports/:userId/goals/:goalId/verdicts — one goal's grade
 * history (oldest first, every grade ever set, superseded ones included)
 * plus the current grade and the report's acknowledgement of it.
 * Same resolveReport boundary as every other per-report read.
 */
export async function listGoalVerdictHistoryHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { session, target } = await resolveReport(req);
    const goalId = String(req.params.goalId ?? "");
    if (!goalId || goalId.length > 200) {
      throw new HttpError(404, "not_found", "No such goal for this report.");
    }
    const { current, history } = await listManagerVerdictHistory(
      session.orgId,
      target._id,
      goalId,
    );
    res.json({ current: currentVerdictToJson(current), history });
  } catch (err) {
    next(err);
  }
}

// ─── review packets (a report's submitted evidence documents) ────────

/**
 * GET /manager/reports/:userId/review-packets — the report's frozen
 * evidence documents, newest first. The LATEST version includes the
 * full content (narrative, per-goal rows, the rendered markdown);
 * older versions are meta-only so the manager can see the submission
 * history without shipping N × 400KB blobs.
 */
export async function listReportReviewPacketsHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { session, target } = await resolveReport(req);
    const col = await getReviewPacketsCollection();
    const filter = { orgId: session.orgId, userId: target._id };
    // Meta-only for the whole history; the heavy content is fetched once,
    // for the newest row only.
    const metaRows = await col
      .find(filter, {
        projection: { payload: 0, markdown: 0, narrative: 0, goals: 0 },
        sort: { submittedAt: -1 },
        limit: 20,
      })
      .toArray();
    const latest = metaRows.length
      ? await col.findOne(filter, { sort: { submittedAt: -1 } })
      : null;
    const rows = metaRows.map((r, i) =>
      i === 0 && latest
        ? {
            ...r,
            narrative: latest.narrative,
            goals: latest.goals,
            markdown: latest.markdown,
            payload: latest.payload,
          }
        : r,
    );
    res.json({
      packets: rows.map((r, i) => ({
        id: r._id.toHexString(),
        version: r.version ?? 1,
        template: r.template ?? null,
        submittedAt: r.submittedAt.toISOString(),
        level: r.level,
        rangeLabel: r.rangeLabel,
        goalCount: r.goalCount,
        starredCount: r.starredCount,
        ...(i === 0
          ? {
              narrative: r.narrative,
              goals: r.goals,
              markdown: r.markdown,
              ...(r.payload ? { payload: r.payload } : {}),
            }
          : {}),
      })),
    });
  } catch (err) {
    next(err);
  }
}

// ─── tier policies (./tier-policies.ts) ──────────────────────────────

/** List every manager tier policy in the org (authoring screen). */
export async function listTierPoliciesHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({ policies: await listPolicies(actorOf(req).orgId) });
  } catch (err) {
    next(err);
  }
}

export async function listGoalCodesHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({ codes: await listGoalCodes(actorOf(req).orgId) });
  } catch (err) {
    next(err);
  }
}

export async function putTierPolicyHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({ policy: await setPolicy(actorOf(req), String(req.params.code ?? ""), (req.body ?? {}) as Record<string, unknown>) });
  } catch (err) {
    next(err);
  }
}

export async function deleteTierPolicyHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    // ?cycleKey=YYYY is a scoped row; ?cycleKey=legacy (or none) the unscoped one.
    const raw = String(req.query.cycleKey ?? "legacy").trim();
    res.json({ ok: true, deleted: await removePolicy(actorOf(req), String(req.params.code ?? ""), /^\d{4}$/.test(raw) ? raw : null) });
  } catch (err) {
    next(err);
  }
}

// ─── claims about automatic goals (modules/goal-claims) ──────────────

export async function listClaimsToConfirmHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({ items: await listTeamClaims(actorOf(req)) });
  } catch (err) {
    next(err);
  }
}

const claimDecision = z.object({ decision: z.enum(["confirm", "decline"]), note: z.string().max(2_000).default("") }).strict();

export async function decideClaimHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { target } = await resolveReport(req);
    res.json(await decideClaim(actorOf(req), target, String(req.params.claimId ?? ""), claimDecision.parse(req.body)));
  } catch (err) {
    next(err);
  }
}

// ─── work queues + approval decisions (./actions.ts) ─────────────────

export async function listDelegatedQueueHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json({ items: await listDelegatedQueue(actorOf(req)) });
  } catch (err) {
    next(err);
  }
}

export async function listApprovalsHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json({ items: await listPendingApprovals(actorOf(req)) });
  } catch (err) {
    next(err);
  }
}

export async function putApprovalDecisionHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { target } = await resolveReport(req);
    const { status } = await decideApproval(
      actorOf(req),
      target,
      String(req.params.goalId ?? ""),
      (req.body ?? {}) as ApprovalDecisionInput,
    );
    res.json({ ok: true, status });
  } catch (err) {
    next(err);
  }
}
