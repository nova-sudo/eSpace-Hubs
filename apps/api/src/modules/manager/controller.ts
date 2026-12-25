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
import { networkMeta, writeAudit } from "../../lib/audit.js";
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
  TierCriteria,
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
import {
  currentCycleKey,
  deleteTierPolicy,
  listTierPolicies,
  upsertTierPolicy,
} from "../../lib/goal-tier-policies.js";
import { createNotification } from "../../lib/notifications.js";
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
  sharedGoalStatus,
  type GoalPeriod,
  specVariant,
  type GoalStatusKey,
} from "./goal-health.js";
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
import {
  findGovernedGoal,
  tierPolicyNotificationData,
  type GovernedGoal,
  type TierPolicyChange,
} from "./tier-policy-notify.js";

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
    const trackerStart = new Map<string, Date>();
    const earliest = (id: string, at: Date) => {
      const cur = trackerStart.get(id);
      if (!cur || at.getTime() < cur.getTime()) trackerStart.set(id, at);
    };
    for (const r of rawSpecRows) earliest(r.goalId, r._id.getTimestamp());
    for (const d of assignedDocs) {
      earliest(
        assignedGoalId(d._id.toHexString()),
        d.createdAt instanceof Date ? d.createdAt : d._id.getTimestamp(),
      );
    }
    for (const a of activity) {
      if (trackerStart.has(a._id) && a.firstId) earliest(a._id, a.firstId.getTimestamp());
    }
    for (const r of rawSpecRows) {
      const approval = (r.spec as { approval?: { status?: unknown; reviewedAt?: unknown } } | undefined)
        ?.approval;
      const ms =
        typeof approval?.reviewedAt === "number"
          ? approval.reviewedAt
          : typeof approval?.reviewedAt === "string"
            ? Date.parse(approval.reviewedAt)
            : NaN;
      if (approval?.status === "approved" && Number.isFinite(ms) && ms > 0) {
        const cur = trackerStart.get(r.goalId);
        if (!cur || ms > cur.getTime()) trackerStart.set(r.goalId, new Date(ms));
      }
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
          ...(periods ? { periods: shared.periods, source: readingSource(spec, variant) } : {}),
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

// ─── tier policies (manager-authored criteria, by Goal Code) ─────────
//
// Distinct from the goal verdict above: that grades ONE report's ONE goal.
// A tier policy sets the CRITERIA TEXT for a Goal Code (L1 or L2), applying
// to every developer whose goal shares that code — org-wide, not scoped to
// this manager's own reports. An L2-code policy takes precedence over its
// parent L1-code policy, per field (see modules/tier-policies/controller.ts
// for the resolution order). `finalTiers` (whole-goal ladder) and
// `cadenceTiers` (per-cadence-window ladder) are set/read independently;
// neither is derived from or compared against the other.

/** Validates a { notAchieved, achieved, overAchieved, roleModel } shape,
 *  each an optional string|null capped at 600 chars. Returns null for an
 *  explicit `null` input (clears the policy field); throws on anything else
 *  malformed. Undefined input means "leave this field untouched". */
function parseTierCriteria(
  raw: unknown,
  fieldName: string,
): TierCriteria | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new HttpError(400, "invalid_tiers", `${fieldName} must be an object or null.`);
  }
  const obj = raw as Record<string, unknown>;
  const out: TierCriteria = {
    notAchieved: null,
    achieved: null,
    overAchieved: null,
    roleModel: null,
  };
  for (const key of ["notAchieved", "achieved", "overAchieved", "roleModel"] as const) {
    const v = obj[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string") {
      throw new HttpError(400, "invalid_tiers", `${fieldName}.${key} must be a string or null.`);
    }
    out[key] = v.slice(0, 600);
  }
  return out;
}

/** List every manager tier policy in the org (authoring screen). */
export async function listTierPoliciesHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const rows = await listTierPolicies(session.orgId);
    res.json({
      policies: rows.map((p) => ({
        code: p.code,
        cycleKey: p.cycleKey ?? null,
        finalTiers: p.finalTiers,
        cadenceTiers: p.cadenceTiers,
        updatedAt: p.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * F6 — the codes that actually exist, with their blast radius. Powers
 * the authoring picker AND the "affects N goals across M people"
 * preview, replacing the free-text input where a typo governed nobody,
 * silently. Scans every goal tree in the org — bounded (tens of users,
 * hundreds of goals) and manager-gated.
 */
export async function listGoalCodesHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const goals = await getGoalsCollection();
    const byCode = new Map<
      string,
      { code: string; level: "L1" | "L2"; title: string; goals: number; people: Set<string> }
    >();
    const tally = (
      code: string,
      level: "L1" | "L2",
      title: string,
      userId: string,
    ) => {
      const key = code.trim();
      if (!key) return;
      let row = byCode.get(key);
      if (!row) {
        row = { code: key, level, title, goals: 0, people: new Set() };
        byCode.set(key, row);
      }
      row.goals += 1;
      row.people.add(userId);
    };
    for await (const tree of goals.find({ orgId: session.orgId })) {
      const uid = String(tree.userId);
      for (const l1 of tree.l1s || []) {
        tally(l1.code || "", "L1", l1.title || "", uid);
        for (const l2 of l1.l2s || []) {
          tally(l2.code || "", "L2", l2.title || "", uid);
        }
      }
    }
    // Shared goals: one L2 per assignee, carrying the goal's code.
    const assigned = await getAssignedGoalsCollection();
    for await (const g of assigned.find({ orgId: session.orgId, status: "active" })) {
      for (const uid of g.assigneeIds) tally(g.code || "", "L2", g.title || "", String(uid));
    }
    res.json({
      codes: [...byCode.values()]
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((r) => ({
          code: r.code,
          level: r.level,
          title: r.title,
          goals: r.goals,
          people: r.people.size,
        })),
    });
  } catch (err) {
    next(err);
  }
}

/** The stored policy row for (code, cycle) — the audit's `before`. */
async function findTierPolicyRow(
  orgId: ObjectId,
  code: string,
  cycleKey: string | null,
) {
  const rows = await listTierPolicies(orgId);
  return (
    rows.find((p) => p.code === code && (p.cycleKey ?? null) === cycleKey) ??
    null
  );
}

/** Audit projection of a policy row — the criteria text itself. */
function tierPolicyAuditState(
  row: { cycleKey?: string | null; finalTiers: TierCriteria | null; cadenceTiers: TierCriteria | null } | null,
) {
  if (!row) return null;
  return {
    cycleKey: row.cycleKey ?? "legacy",
    finalTiers: row.finalTiers ?? null,
    cadenceTiers: row.cadenceTiers ?? null,
  };
}

/** Set (or clear) the final and/or cadence tier criteria for a Goal Code. */
export async function putTierPolicyHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const code = (req.params.code || "").trim();
    if (!code) {
      throw new HttpError(400, "invalid_code", "A Goal Code is required.");
    }
    const body = (req.body ?? {}) as {
      finalTiers?: unknown;
      cadenceTiers?: unknown;
      cycleKey?: unknown;
    };
    const finalTiers = parseTierCriteria(body.finalTiers, "finalTiers");
    const cadenceTiers = parseTierCriteria(body.cadenceTiers, "cadenceTiers");
    if (finalTiers === undefined && cadenceTiers === undefined) {
      throw new HttpError(
        400,
        "nothing_to_set",
        "Provide finalTiers and/or cadenceTiers.",
      );
    }
    // F6 — every new write is cycle-scoped. Omitted → the current year;
    // an explicit key must look like one so a typo can't mint a policy
    // no cycle will ever resolve.
    const cycleKey =
      body.cycleKey === undefined || body.cycleKey === null
        ? currentCycleKey()
        : String(body.cycleKey).trim();
    if (!/^\d{4}$/.test(cycleKey)) {
      throw new HttpError(400, "invalid_cycle", 'cycleKey must be "YYYY".');
    }

    const beforeRow = await findTierPolicyRow(session.orgId, code, cycleKey);
    const updated = await upsertTierPolicy({
      orgId: session.orgId,
      code,
      cycleKey,
      finalTiers,
      cadenceTiers,
      setBy: session.userId,
    });

    // Org-wide grading criteria, last-write-wins across managers —
    // exactly the kind of write the audit page must be able to answer
    // "who changed this and when, from what to what" for.
    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "manager.tier_policy.set",
      targetType: "tier_policy",
      targetId: updated.code,
      before: tierPolicyAuditState(beforeRow),
      after: tierPolicyAuditState(updated),
      ...networkMeta(req),
    });

    // F6 — the governed must hear about it: changed criteria discovered
    // at grading time is the exact trust failure this feature exists to
    // close. Best-effort and after the response-critical work.
    void notifyGovernedEngineers(session.orgId, session.userId, code, cycleKey);

    res.json({
      policy: {
        code: updated.code,
        cycleKey: updated.cycleKey ?? null,
        finalTiers: updated.finalTiers,
        cadenceTiers: updated.cadenceTiers,
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Notify every engineer whose tree carries `code` that its grading
 * criteria changed. Fire-and-forget from the policy PUT / DELETE — a
 * notify failure must never fail the save.
 *
 * Each row carries `goalCode` and — per recipient — the `goalId` of THEIR
 * goal with that code, so the bell deep-links to it rather than the bare
 * Goals page (see ./tier-policy-notify.ts for how the goal is picked).
 */
async function notifyGovernedEngineers(
  orgId: ObjectId,
  actorUserId: ObjectId,
  code: string,
  cycleKey: string | null,
  change: TierPolicyChange = "set",
): Promise<void> {
  try {
    const goals = await getGoalsCollection();
    // userId → the goal the policy governs for them (own tree first; a
    // shared goal with the code only when the tree has no match).
    const affected = new Map<string, GovernedGoal | null>();
    for await (const tree of goals.find({ orgId })) {
      const goal = findGovernedGoal(tree.l1s, code);
      if (goal) affected.set(String(tree.userId), goal);
    }
    const assigned = await getAssignedGoalsCollection();
    for await (const g of assigned.find({ orgId, status: "active", code })) {
      const goal: GovernedGoal = {
        goalId: assignedGoalId(g._id.toHexString()),
        goalTitle: g.title || null,
      };
      for (const uid of g.assigneeIds) {
        const key = String(uid);
        if (!affected.get(key)) affected.set(key, goal);
      }
    }
    const scope = cycleKey ? ` for ${cycleKey}` : "";
    for (const [uid, goal] of affected) {
      if (uid === String(actorUserId)) continue;
      const which = goal?.goalTitle ? `"${goal.goalTitle}"` : "Your matching goal";
      void createNotification({
        orgId,
        userId: new ObjectId(uid),
        kind: "tier_policy_updated",
        title: (change === "deleted"
          ? `Grading criteria removed: ${code}`
          : `Grading criteria updated: ${code}`
        ).slice(0, 200),
        body:
          change === "deleted"
            ? `Your manager removed the achievement-tier policy for Goal Code ${code}${scope}. ${which} is graded against its own ladder again.`
            : `Your manager changed the achievement-tier criteria governing Goal Code ${code}${scope}. ${which} is now graded against the new ladder.`,
        data: tierPolicyNotificationData({ code, cycleKey, change, goal }),
        createdBy: actorUserId,
      });
    }
  } catch {
    /* best-effort by design */
  }
}

/** Remove a Goal Code's manager policy entirely — matching goals fall back
 *  to their own AI-extracted / self-authored tiers again. */
export async function deleteTierPolicyHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const code = (req.params.code || "").trim();
    // Row identity: ?cycleKey=YYYY targets a scoped row; ?cycleKey=legacy
    // (or omitted) targets the unscoped pre-F6 row. Deleting one never
    // touches the other.
    const rawCycle = String(req.query.cycleKey ?? "legacy").trim();
    const cycleKey = /^\d{4}$/.test(rawCycle) ? rawCycle : null;
    const beforeRow = await findTierPolicyRow(session.orgId, code, cycleKey);
    const deleted = await deleteTierPolicy(session.orgId, code, cycleKey);
    if (deleted) {
      await writeAudit({
        orgId: session.orgId,
        actorUserId: session.userId,
        actorRole: session.role,
        action: "manager.tier_policy.delete",
        targetType: "tier_policy",
        targetId: code,
        before: tierPolicyAuditState(beforeRow),
        after: { cycleKey: cycleKey ?? "legacy", deleted: true },
        ...networkMeta(req),
      });
      // The governed goals just lost their manager ladder — same trust
      // rule as the PUT: they hear about it now, not at grading time.
      void notifyGovernedEngineers(
        session.orgId,
        session.userId,
        code,
        cycleKey,
        "deleted",
      );
    }
    res.json({ ok: true, deleted });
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
