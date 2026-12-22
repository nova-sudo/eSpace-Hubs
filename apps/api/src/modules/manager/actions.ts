/**
 * What a manager can do for a direct report, as services: grade a goal,
 * decide a tracker approval, and read the two work queues behind those
 * decisions. The website's routes (./controller.ts) and the MCP manager
 * tools (modules/mcp/manager-tools.ts) both call these, so the rules, the
 * audit row and the notice to the report are the same from either side.
 *
 * Callers resolve `target` first (./resolve-report.ts, or team-access.ts
 * for MCP). Nothing here re-checks who the target reports to.
 */

import type { ObjectId } from "mongodb";
import * as sharedGoalSpecs from "@espace-devhub/shared/goal-specs";
import {
  getGoalSpecsCollection,
  getGoalsCollection,
  getUsersCollection,
} from "../../db/collections.js";
import type { GoalTier, User, UserRole } from "../../db/types.js";
import { withAssignedTree } from "../../lib/assigned-goals.js";
import { writeAudit } from "../../lib/audit.js";
import {
  ackToJson,
  isAcceptablePeriodKey,
  listManagerVerdictsForSubjects,
  PERIOD_YEAR_WINDOW,
  recordManagerVerdict,
  verdictPeriodKey,
} from "../../lib/manager-verdicts.js";
import { createNotification } from "../../lib/notifications.js";
import { primaryRole } from "../../lib/user-roles.js";
import { HttpError } from "../../middleware/error-handler.js";
import {
  applyApprovedLadders,
  projectApprovalLadders,
  type ApprovalLadders,
} from "./approval-ladders.js";
import { specKindLabel } from "./goal-health.js";

/** The manager acting, and what their audit rows carry. */
export interface ManagerActor {
  orgId: ObjectId;
  userId: ObjectId;
  role: UserRole;
  ip?: string | null;
  ua?: string | null;
  /** Extra fields for the audit row's `after`, e.g. `{ via: "mcp" }`. */
  auditExtra?: Record<string, unknown>;
}

/**
 * The query-template registry, reached structurally. The approval projection
 * is the only thing here that needs it, and it must never be the reason this
 * endpoint 500s: if the registry isn't reachable the approval card simply
 * loses one description line, which is a far better failure than a manager
 * unable to see their queue at all.
 */
const queryRegistry = sharedGoalSpecs as unknown as {
  describeQuerySource?: (source: unknown) => string;
};

// ─── grade a report's goal (manager-authored tier verdict) ───────────

export const TIERS: readonly GoalTier[] = [
  "not_achieved",
  "achieved",
  "over_achieved",
  "role_model",
];

export const TIER_LABEL: Record<GoalTier, string> = {
  not_achieved: "Not achieved",
  achieved: "Achieved",
  over_achieved: "Over achieved",
  role_model: "Role model",
};

/** Map every L2 goal id in a report's tree → its title. */
function goalTitleMap(
  tree: { l1s?: { l2s?: { id: string; title: string }[] }[] } | null,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const l1 of tree?.l1s ?? []) {
    for (const l2 of l1.l2s ?? []) map.set(l2.id, l2.title);
  }
  return map;
}

export interface GoalVerdictResult {
  /** Same tier and note as the grade on file: nothing was written. */
  unchanged: boolean;
  goalTitle: string;
  verdict: {
    goalId: string;
    tier: GoalTier;
    note: string;
    gradedByName: string;
    source: "manager";
    periodKey: string;
    changedFrom: GoalTier | null;
    eventId: string;
  };
}

/** Set the grade of record on one of a report's goals (append-only). */
export async function setGoalVerdict(
  actor: ManagerActor,
  target: User,
  goalId: string,
  input: { tier: unknown; note?: unknown; periodKey?: unknown },
): Promise<GoalVerdictResult> {
  if (typeof input.tier !== "string" || !TIERS.includes(input.tier as GoalTier)) {
    throw new HttpError(400, "invalid_tier", "Pick one of the four achievement tiers.");
  }
  const tier = input.tier as GoalTier;
  const note = typeof input.note === "string" ? input.note.slice(0, 4_000) : "";
  // Optional grading period. Omitted → the calendar year of the grade.
  // Only YYYY / YYYY-Qn / YYYY-Hn / YYYY-MM within ±2 years of now.
  if (
    input.periodKey !== undefined &&
    input.periodKey !== null &&
    !isAcceptablePeriodKey(input.periodKey)
  ) {
    throw new HttpError(
      400,
      "invalid_period",
      `periodKey must look like "2026", "2026-Q1", "2026-H1" or "2026-03", within ${PERIOD_YEAR_WINDOW} years of now.`,
    );
  }
  const periodKey = isAcceptablePeriodKey(input.periodKey) ? input.periodKey : null;

  // The goal must exist in this report's tree — no orphan verdicts.
  // Shared goals count: the line manager grades them like any other.
  const tree = await withAssignedTree(
    actor.orgId,
    target._id,
    await getGoalsCollection().then((c) =>
      c.findOne({ orgId: actor.orgId, userId: target._id }),
    ),
  );
  const titles = goalTitleMap(tree);
  if (!titles.has(goalId)) {
    throw new HttpError(404, "not_found", "No such goal for this report.");
  }
  const goalTitle = titles.get(goalId) ?? "a goal";

  // The manager's display name, denormalised onto the verdict + notice.
  const manager = await getUsersCollection().then((c) =>
    c.findOne({ _id: actor.userId, orgId: actor.orgId }),
  );
  const managerName = manager?.displayName ?? "Your manager";

  // Append-only: the previous grade for this period is superseded, not
  // overwritten (lib/manager-verdicts.ts).
  const written = await recordManagerVerdict({
    orgId: actor.orgId,
    subjectUserId: target._id,
    goalId,
    tier,
    note,
    gradedBy: actor.userId,
    gradedByName: managerName,
    periodKey,
  });

  // Same tier + note as the active grade: nothing changed, so no audit
  // row, no "changed a grade" notice, and the report's ack is kept.
  if (written.unchanged) {
    return {
      unchanged: true,
      goalTitle,
      verdict: {
        goalId,
        tier,
        note,
        gradedByName: written.before?.gradedByName ?? managerName,
        source: "manager",
        periodKey: written.periodKey,
        changedFrom: null,
        eventId: written.eventId.toHexString(),
      },
    };
  }
  const tierChanged = Boolean(written.before && written.before.tier !== tier);

  // The grade of record has HR consequences — it must leave a trace,
  // with what it replaced. The action name predates grade history and
  // is kept so existing audit rows and saved filters still match.
  await writeAudit({
    orgId: actor.orgId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "manager.goal_verdict.set",
    targetType: "goal",
    targetId: goalId,
    before: written.before
      ? {
          subjectUserId: target._id.toHexString(),
          periodKey: written.periodKey,
          tier: written.before.tier,
          gradedByName: written.before.gradedByName,
          gradedAt: written.before.gradedAt.toISOString(),
          hasNote: written.before.note.length > 0,
        }
      : null,
    after: {
      subjectUserId: target._id.toHexString(),
      periodKey: written.periodKey,
      tier,
      hasNote: note.length > 0,
      eventId: written.eventId.toHexString(),
      ...actor.auditExtra,
    },
    ip: actor.ip ?? null,
    ua: actor.ua ?? null,
  });

  // Best-effort inbox notice — must never block the grade itself.
  void createNotification({
    orgId: actor.orgId,
    userId: target._id,
    kind: "manager_graded",
    title: tierChanged
      ? "Your manager changed a grade"
      : written.before
        ? "Your manager updated a grade note"
        : "Your manager graded a goal",
    // A changed grade says so — a silent downgrade was the trust gap.
    body:
      tierChanged && written.before
        ? `${managerName} changed "${goalTitle}" from ${TIER_LABEL[written.before.tier]} to ${TIER_LABEL[tier]}.`
        : `${managerName} set "${goalTitle}" to ${TIER_LABEL[tier]}.`,
    data: {
      goalId,
      tier,
      goalTitle,
      gradedByName: managerName,
      note,
      periodKey: written.periodKey,
      previousTier: written.before?.tier ?? null,
    },
    createdBy: actor.userId,
  });

  return {
    unchanged: false,
    goalTitle,
    verdict: {
      goalId,
      tier,
      note,
      gradedByName: managerName,
      source: "manager",
      periodKey: written.periodKey,
      changedFrom: written.before?.tier ?? null,
      eventId: written.eventId.toHexString(),
    },
  };
}

// ─── delegated queue (goals across all reports awaiting your verdict) ─

export interface DelegatedItem {
  user: {
    id: string;
    displayName: string;
    role: UserRole;
    department: string | null;
  };
  goal: { id: string; title: string; category: string };
  kindLabel: string | null;
  /** What each tier takes for this goal, so it can be graded against. */
  tiers: ApprovalLadders["tiers"];
  note: string;
  /** When the goal was classified as yours to judge — the queue shows
   *  how long each item has been waiting, which a bare list can't. */
  since: string | null;
  /** `note` is the rationale the manager wrote WITH the grade. The queue
   *  shows it, and re-opening the drawer edits it — without it the drawer
   *  re-opened empty and saved that emptiness over the real note. */
  verdict: {
    tier: string;
    gradedAt: string;
    gradedByName: string;
    note: string;
    ack: { at: string; disagree: boolean; note: string } | null;
  } | null;
}

export async function listDelegatedQueue(
  actor: Pick<ManagerActor, "orgId" | "userId">,
): Promise<DelegatedItem[]> {
  const orgId = actor.orgId;

  const users = await getUsersCollection();
  const reports = await users
    .find({ orgId, managerId: actor.userId, status: { $ne: "disabled" } })
    .toArray();
  if (reports.length === 0) {
    return [];
  }
  const reportIds = reports.map((u) => u._id);
  const reportMap = new Map(reports.map((u) => [u._id.toHexString(), u]));

  const [specDocs, treeDocs, verdictDocs] = await Promise.all([
    getGoalSpecsCollection().then((c) =>
      c
        .find({
          orgId,
          userId: { $in: reportIds },
          "spec.delegated.delegated": true,
          "spec.delegated.judge": "manager",
        })
        .toArray(),
    ),
    getGoalsCollection().then((c) =>
      c.find({ orgId, userId: { $in: reportIds } }).toArray(),
    ),
    listManagerVerdictsForSubjects(orgId, reportIds),
  ]);

  // (userId:goalId) → goal title/category, from each report's tree.
  const goalMeta = new Map<string, { title: string; category: string }>();
  for (const t of treeDocs) {
    const uid = t.userId.toHexString();
    for (const l1 of t.l1s ?? []) {
      for (const l2 of l1.l2s ?? []) {
        goalMeta.set(`${uid}:${l2.id}`, {
          title: l2.title,
          category: l2.category,
        });
      }
    }
  }
  const verdictMap = new Map(
    verdictDocs.map((v) => [`${v.subjectUserId.toHexString()}:${v.goalId}`, v]),
  );

  const items: DelegatedItem[] = [];
  for (const s of specDocs) {
    const uid = s.userId.toHexString();
    const user = reportMap.get(uid);
    const meta = goalMeta.get(`${uid}:${s.goalId}`);
    if (!user || !meta) continue; // orphan spec (goal removed)
    const dnote = (s.spec.delegated as { note?: unknown } | null | undefined)
      ?.note;
    const v = verdictMap.get(`${uid}:${s.goalId}`) ?? null;
    items.push({
      user: {
        id: uid,
        displayName: user.displayName,
        role: primaryRole(user),
        department: user.department ?? null,
      },
      goal: { id: s.goalId, title: meta.title, category: meta.category },
      kindLabel: specKindLabel(s.spec),
      tiers: projectApprovalLadders(s.spec).tiers,
      note: typeof dnote === "string" ? dnote : "",
      since: s.generatedAt ? s.generatedAt.toISOString() : null,
      verdict: v
        ? {
            tier: v.tier,
            gradedAt: v.gradedAt.toISOString(),
            gradedByName: v.gradedByName,
            note: v.note,
            ack: ackToJson(v.ack),
          }
        : null,
    });
  }

  // Ungraded first (need your call), then by engineer, then goal.
  items.sort((a, b) => {
    const av = a.verdict ? 1 : 0;
    const bv = b.verdict ? 1 : 0;
    if (av !== bv) return av - bv;
    const n = a.user.displayName.localeCompare(b.user.displayName);
    return n !== 0 ? n : a.goal.title.localeCompare(b.goal.title);
  });

  return items;
}

// ─── BYO approvals (Build-Your-Own trackers pending your approval) ────

export interface ApprovalItem {
  user: {
    id: string;
    displayName: string;
    role: UserRole;
    department: string | null;
  };
  goal: { id: string; title: string; category: string };
  submittedAt: number | null;
  cadence: string | null;
  fields: { kind: string; label: string }[];
  /**
   * Fields the tracker READS instead of asking for — gathered from the base
   * schema AND from every per-period schema, because a query buried in week 9
   * is still a query this approval authorises.
   *
   * Plain English only. This is the human check on a query an AI composed, so
   * what ships is the sentence — "Checks AGENTS.md exists in espace/hubs
   * (GitHub)" — never a template id or a URL. An approver can't audit
   * `repo_file_exists`, and shouldn't have to.
   */
  autoFields: { label: string; description: string; provider: string | null }[];
  /**
   * Per-period content, when the tracker authored any. The manager is
   * approving a PLAN, not just a form — without this a 13-week tracker with
   * distinct weekly deliverables and a uniform one look identical in the
   * queue, and the thing most worth reviewing is invisible.
   */
  periods: { label: string; dueAt: string | null }[];
  /** Both ladders + whether the user (or an approver) locked them. */
  tiers: ApprovalLadders["tiers"];
  cadenceTiers: ApprovalLadders["cadenceTiers"];
  tiersSource: ApprovalLadders["tiersSource"];
}

/**
 * Turn every field carrying a `source` — wherever in the spec it lives — into
 * one legible sentence for the approver. Deduped on the sentence itself: a
 * 13-week plan that checks the same file every week should read as one line,
 * not thirteen identical ones.
 */
function collectAutoFields(
  baseFields: unknown[],
  periods: unknown,
): { label: string; description: string; provider: string | null }[] {
  const out: { label: string; description: string; provider: string | null }[] = [];
  const seen = new Set<string>();

  const consider = (f: unknown): void => {
    const o = f && typeof f === "object" ? (f as Record<string, unknown>) : null;
    const source =
      o?.source && typeof o.source === "object"
        ? (o.source as Record<string, unknown>)
        : null;
    if (!source || typeof source.query !== "string") return;
    let description: string;
    try {
      description = queryRegistry.describeQuerySource?.(source) ?? "";
    } catch {
      description = "";
    }
    // No sentence, no row. A template id in the approval queue is worse than
    // nothing — it looks reviewed without being reviewable.
    if (!description) return;
    const label = typeof o?.label === "string" ? o.label : "";
    const key = `${label}::${description}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      label,
      description: description.slice(0, 240),
      provider: typeof source.provider === "string" ? source.provider : null,
    });
  };

  for (const f of baseFields) consider(f);
  for (const p of Array.isArray(periods) ? periods : []) {
    const o = p && typeof p === "object" ? (p as Record<string, unknown>) : null;
    for (const f of Array.isArray(o?.fields) ? (o.fields as unknown[]) : []) {
      consider(f);
    }
  }
  return out.slice(0, 20);
}

export async function listPendingApprovals(
  actor: Pick<ManagerActor, "orgId" | "userId">,
): Promise<ApprovalItem[]> {
  const orgId = actor.orgId;

  const users = await getUsersCollection();
  const reports = await users
    .find({ orgId, managerId: actor.userId, status: { $ne: "disabled" } })
    .toArray();
  if (reports.length === 0) {
    return [];
  }
  const reportIds = reports.map((u) => u._id);
  const reportMap = new Map(reports.map((u) => [u._id.toHexString(), u]));

  const [specDocs, treeDocs] = await Promise.all([
    getGoalSpecsCollection().then((c) =>
      c
        .find({
          orgId,
          userId: { $in: reportIds },
          "spec.approval.status": "pending",
        })
        .toArray(),
    ),
    getGoalsCollection().then((c) =>
      c.find({ orgId, userId: { $in: reportIds } }).toArray(),
    ),
  ]);

  const goalMeta = new Map<string, { title: string; category: string }>();
  for (const t of treeDocs) {
    const uid = t.userId.toHexString();
    for (const l1 of t.l1s ?? []) {
      for (const l2 of l1.l2s ?? []) {
        goalMeta.set(`${uid}:${l2.id}`, {
          title: l2.title,
          category: l2.category,
        });
      }
    }
  }

  const items: ApprovalItem[] = [];
  for (const s of specDocs) {
    const uid = s.userId.toHexString();
    const user = reportMap.get(uid);
    const meta = goalMeta.get(`${uid}:${s.goalId}`);
    if (!user || !meta) continue;
    const spec = s.spec;
    const approval = spec.approval as { submittedAt?: unknown } | undefined;
    const composed = spec.composed as
      | { cadence?: unknown; periods?: unknown }
      | undefined;
    // Labels + due dates only: enough to see the SHAPE of the plan without
    // shipping every per-period field schema into a list view.
    const periods = (Array.isArray(composed?.periods) ? composed.periods : [])
      .map((p) => {
        const o = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
        return {
          label: typeof o.label === "string" ? o.label.slice(0, 160) : "",
          dueAt: typeof o.dueAt === "string" ? o.dueAt : null,
        };
      })
      .filter((p) => p.label)
      .slice(0, 53);
    const rawFields = Array.isArray(spec.fields) ? spec.fields : [];
    const fields = rawFields
      .map((f) => {
        const o =
          f && typeof f === "object" ? (f as Record<string, unknown>) : {};
        return {
          kind: typeof o.kind === "string" ? o.kind : "",
          label: typeof o.label === "string" ? o.label : "",
        };
      })
      .slice(0, 10);
    const autoFields = collectAutoFields(rawFields, composed?.periods);

    items.push({
      user: {
        id: uid,
        displayName: user.displayName,
        role: primaryRole(user),
        department: user.department ?? null,
      },
      goal: { id: s.goalId, title: meta.title, category: meta.category },
      submittedAt:
        typeof approval?.submittedAt === "number"
          ? approval.submittedAt
          : null,
      cadence: typeof composed?.cadence === "string" ? composed.cadence : null,
      fields,
      autoFields,
      periods,
      ...projectApprovalLadders(spec),
    });
  }

  items.sort(
    (a, b) =>
      (a.submittedAt ?? 0) - (b.submittedAt ?? 0) ||
      a.user.displayName.localeCompare(b.user.displayName),
  );

  return items;
}

export interface ApprovalDecisionInput {
  decision: unknown;
  note?: unknown;
  /** Edited ladders ride along on approve only (./approval-ladders.ts). */
  tiers?: unknown;
  cadenceTiers?: unknown;
}

/** Approve a report's pending tracker, or send it back with a note. */
export async function decideApproval(
  actor: ManagerActor,
  target: User,
  goalId: string,
  input: ApprovalDecisionInput,
): Promise<{ status: "approved" | "rejected"; goalTitle: string; laddersChanged: boolean }> {
  if (input.decision !== "approve" && input.decision !== "request_changes") {
    throw new HttpError(
      400,
      "invalid_decision",
      "Decision must be approve or request_changes.",
    );
  }
  const approved = input.decision === "approve";
  const note = typeof input.note === "string" ? input.note.slice(0, 2_000) : "";

  const specs = await getGoalSpecsCollection();
  const [doc, tree] = await Promise.all([
    specs.findOne({
      orgId: actor.orgId,
      userId: target._id,
      goalId,
    }),
    getGoalsCollection().then((c) =>
      c.findOne({ orgId: actor.orgId, userId: target._id }),
    ),
  ]);
  // The goal must still be in the report's tree — the queue hides specs
  // orphaned by a deleted L2, so deciding one is never legitimate.
  const titles = goalTitleMap(tree);
  if (!doc || typeof goalId !== "string" || !titles.has(goalId)) {
    throw new HttpError(404, "not_found", "No such goal for this report.");
  }
  const existing =
    (doc.spec.approval as
      | { submittedAt?: unknown; status?: unknown; reviewedByName?: unknown }
      | undefined) ?? {};
  // Same rule as the admin twin: only a still-pending approval can be
  // decided (a double-click or a stale queue tab must not flip a decision,
  // nor stamp an approval block onto a spec that never had one).
  if (existing.status !== "pending") {
    throw new HttpError(409, "not_pending", "This goal isn't waiting for approval any more.");
  }
  // Ladder edits ride along on approve only; request_changes ignores them.
  const ladders = applyApprovedLadders(doc.spec, approved ? input : {});
  if (ladders.errors.length > 0) {
    throw new HttpError(400, "invalid_tiers", ladders.errors.join("; "));
  }
  const laddersChanged = ladders.changed.tiers || ladders.changed.cadenceTiers;

  const manager = await getUsersCollection().then((c) =>
    c.findOne({ _id: actor.userId, orgId: actor.orgId }),
  );
  const managerName = manager?.displayName ?? "Your manager";

  const approval: Record<string, unknown> = {
    status: approved ? "approved" : "rejected",
    reviewedBy: actor.userId.toHexString(),
    reviewedByName: managerName,
    reviewedAt: Date.now(),
  };
  if (typeof existing.submittedAt === "number") {
    approval.submittedAt = existing.submittedAt;
  }
  if (note) approval.note = note;

  const upd = await specs.updateOne(
    {
      orgId: actor.orgId,
      userId: target._id,
      goalId,
      "spec.approval.status": "pending",
    },
    { $set: { "spec.approval": approval, ...ladders.set } },
  );
  if (upd.matchedCount === 0) {
    throw new HttpError(409, "not_pending", "This goal isn't waiting for approval any more.");
  }

  await writeAudit({
    orgId: actor.orgId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "manager.goal_approval.decide",
    targetType: "goal_spec",
    targetId: goalId,
    before: {
      subjectUserId: target._id.toHexString(),
      status: typeof existing.status === "string" ? existing.status : null,
      reviewedByName:
        typeof existing.reviewedByName === "string"
          ? existing.reviewedByName
          : null,
    },
    after: {
      subjectUserId: target._id.toHexString(),
      decision: input.decision,
      status: approval.status,
      hasNote: note.length > 0,
      tiersChanged: ladders.changed.tiers,
      cadenceTiersChanged: ladders.changed.cadenceTiers,
      ...actor.auditExtra,
    },
    ip: actor.ip ?? null,
    ua: actor.ua ?? null,
  });

  const goalTitle = titles.get(goalId) ?? "your goal";

  void createNotification({
    orgId: actor.orgId,
    userId: target._id,
    kind: approved ? "goal_approved" : "goal_changes_requested",
    title: approved
      ? "Your goal was approved"
      : "Your manager requested changes",
    body: approved
      ? `${managerName} approved "${goalTitle}" — it's live now.` +
        (laddersChanged ? " Your manager adjusted the achievement levels." : "")
      : `${managerName} asked for changes to "${goalTitle}" before it goes live.`,
    data: { goalId, goalTitle, decision: input.decision, note },
    createdBy: actor.userId,
  });

  return { status: approved ? "approved" : "rejected", goalTitle, laddersChanged };
}

// ─── disputed grades ─────────────────────────────────────────────────

export interface DisputedGrade {
  user: { id: string; displayName: string };
  goal: { id: string; title: string };
  /** The grade event the report disagreed with. */
  gradeId: string | null;
  tier: GoalTier;
  note: string;
  gradedByName: string;
  gradedAt: string;
  periodKey: string;
  dispute: { note: string; at: string };
}

/**
 * Grades my active reports disagreed with and nobody has answered yet,
 * oldest dispute first. A new grade clears the acknowledgement, so an
 * answered dispute drops out by itself.
 */
export async function listDisputedGrades(
  actor: Pick<ManagerActor, "orgId" | "userId">,
): Promise<DisputedGrade[]> {
  const { orgId } = actor;
  const reports = await getUsersCollection().then((c) =>
    c.find({ orgId, managerId: actor.userId, status: { $ne: "disabled" } }).toArray(),
  );
  const verdicts = await listManagerVerdictsForSubjects(orgId, reports.map((u) => u._id));
  const disputed = verdicts.filter((v) => v.ack?.disagree === true);
  if (disputed.length === 0) return [];

  const out: DisputedGrade[] = [];
  for (const user of reports) {
    const mine = disputed.filter((v) => v.subjectUserId.equals(user._id));
    if (mine.length === 0) continue;
    const titles = goalTitleMap(
      await withAssignedTree(
        orgId,
        user._id,
        await getGoalsCollection().then((c) => c.findOne({ orgId, userId: user._id })),
      ),
    );
    for (const v of mine) {
      const title = titles.get(v.goalId);
      if (title === undefined) continue; // the goal is gone from the tree
      out.push({
        user: { id: user._id.toHexString(), displayName: user.displayName },
        goal: { id: v.goalId, title },
        gradeId: v.eventId ? v.eventId.toHexString() : null,
        tier: v.tier,
        note: v.note,
        gradedByName: v.gradedByName,
        gradedAt: v.gradedAt.toISOString(),
        periodKey: verdictPeriodKey(v),
        dispute: { note: v.ack!.note, at: v.ack!.at.toISOString() },
      });
    }
  }
  return out.sort((a, b) => a.dispute.at.localeCompare(b.dispute.at));
}
