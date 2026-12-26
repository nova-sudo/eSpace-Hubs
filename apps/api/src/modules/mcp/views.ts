/**
 * Pure shaping for MCP tool results — turns the app's stored shapes into
 * compact JSON an assistant can read. No IO here, so it is unit-tested
 * directly (views.test.ts).
 */

import { GOAL_STATUS, SEVERITY } from "@espace-devhub/shared/goal-specs";
import type { CompletionPlanGoal, GoalL1, GoalL2 } from "../../db/types.js";
import type { GoalPeriod } from "../manager/goal-health.js";
import type { GoalDetail, GoalFile, GoalHealth, GoalTreeView, RawEntry, SnapshotView } from "./data.js";
import type { ClaimJson } from "../goal-claims/claims.js";
import { loggingGuide } from "./logging.js";
import { submissionsOf } from "./submissions.js";
import {
  dayDiff, latestReading, periodCounts, periodWord, runsOf, savedReadings, visiblePeriods, type PeriodCounts, type Reading,
} from "./timeline.js";
import { settingsOf } from "./tracker-settings.js";
import { targetStanding, type TargetStanding } from "./standing.js";

export interface GoalListItem {
  id: string;
  code: string;
  title: string;
  weightage: number;
  priority: string;
  startDate: string;
  dueDate: string;
  /** Where the goal stands; null when its health isn't known. */
  status: string | null;
  statusLabel: string | null;
  tier: TierView | null;
}

export interface TierView {
  tier: string;
  source: "ai" | "manager";
  gradedAt: string;
}

export interface ObjectiveListItem {
  id: string;
  code: string;
  title: string;
  category: string;
  weightage: number;
  goals: GoalListItem[];
}

function objectiveView(l1: GoalL1, rows: Map<string, HealthRow>): ObjectiveListItem {
  return {
    id: l1.id,
    code: l1.code,
    title: l1.title,
    category: l1.category,
    weightage: l1.weightage,
    goals: (l1.l2s ?? []).map((l2) => ({
      id: l2.id,
      code: l2.code,
      title: l2.title,
      weightage: l2.weightage,
      priority: l2.priority,
      startDate: l2.startDate,
      dueDate: l2.dueDate,
      ...standing(rows.get(l2.id)),
    })),
  };
}

export function goalListView(tree: GoalTreeView, includeShared: boolean, health: GoalHealth) {
  const rows = rowsById(health);
  const objectives = tree.l1s.map((l1) => objectiveView(l1, rows));
  const shared = includeShared ? tree.assigned.flatMap((l1) => objectiveView(l1, rows).goals) : [];
  return {
    objectives,
    sharedGoals: shared,
    totals: {
      objectives: objectives.length,
      goals: objectives.reduce((n, o) => n + o.goals.length, 0),
      sharedGoals: shared.length,
    },
    updatedAt: tree.updatedAt,
  };
}

type HealthRow = GoalHealth["groups"][number]["goals"][number];

const rowsById = (health: GoalHealth) =>
  new Map(health.groups.flatMap((g) => g.goals).map((r) => [r.id, r]));

const goalsById = (tree: GoalTreeView) =>
  new Map([...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []).map((l2) => [l2.id, l2]));

const tierView = (r: HealthRow): TierView | null =>
  r.tier ? { tier: r.tier.tier, source: r.tier.source, gradedAt: r.tier.gradedAt } : null;

function standing(r: HealthRow): { status: string; statusLabel: string; tier: TierView | null };
function standing(r: HealthRow | undefined): { status: string | null; statusLabel: string | null; tier: TierView | null };
function standing(r: HealthRow | undefined) {
  if (!r) return { status: null, statusLabel: null, tier: null };
  return isDelegated(r)
    ? { status: "delegated", statusLabel: "Delegated", tier: tierView(r) }
    : { status: r.status, statusLabel: r.statusLabel, tier: tierView(r) };
}

const isAutomatic = (r: Pick<HealthRow, "variant"> | undefined): boolean => r?.variant === "auto";

/** A goal's periods worth showing, or null when it has none. */
const periodsFor = (r: HealthRow | undefined, goal: GoalL2 | undefined): GoalPeriod[] | null =>
  r?.periods ? visiblePeriods(r.periods, goal?.dueDate ?? "") : null;

const readingFor = (r: HealthRow | undefined, snapshots: SnapshotView[]) =>
  r ? latestReading(r.id, r.source ?? null, snapshots, { reading: r.reading, asOf: r.readingAsOf }) : null;

/**
 * Someone else judges this goal. The shared status model files it under
 * "Needs setup", but there is nothing for the user to set up or log.
 */
export const isDelegated = (r: Pick<HealthRow, "readiness">): boolean => r.readiness === "delegated";

/** Whether a goal's status asks the user to do something. */
export const needsUser = (r: Pick<HealthRow, "readiness" | "status">): boolean =>
  ACTIONABLE.has(r.status) && !isDelegated(r);

/** Goals per status, with the delegated ones counted on their own. */
function statusCounts(health: GoalHealth): Record<string, number> {
  const counts = { ...health.summary.byStatus };
  for (const r of health.groups.flatMap((g) => g.goals).filter(isDelegated)) {
    const left = (counts[r.status] ?? 0) - 1;
    if (left > 0) counts[r.status] = left;
    else delete counts[r.status];
    counts.delegated = (counts.delegated ?? 0) + 1;
  }
  return counts;
}

/** A review packet's reading is free text; the full one is on the goal itself. */
const MAX_READING = 60;
const short = (r: Reading | null): Reading | null =>
  r && r.text.length > MAX_READING ? { ...r, text: `${r.text.slice(0, MAX_READING - 1).trimEnd()}…` } : r;

/** `targets`: each goal's number against its target (standing.ts), which `health` doesn't hold. */
export function goalHealthView(
  health: GoalHealth, tree: GoalTreeView, snapshots: SnapshotView[], now: Date, targets: ReadonlyMap<string, TargetStanding> = new Map(),
) {
  const { summary } = health;
  const dates = goalsById(tree);
  const objectives = health.groups.map((g) => ({
    id: g.l1.id,
    title: g.l1.title,
    goals: g.goals.map((r) => {
      const goal = dates.get(r.id);
      const periods = periodsFor(r, goal);
      return {
        id: r.id,
        code: r.code,
        title: r.title,
        ...standing(r),
        reason: r.statusReason,
        cadence: r.cadence,
        entries: r.entryCount,
        lastActivityAt: r.lastActivityAt,
        startDate: goal?.startDate || null,
        dueDate: goal?.dueDate || null,
        automatic: isAutomatic(r),
        counts: periods && periodCounts(periods),
        runs: periods && runsOf(periods),
        reading: short(readingFor(r, snapshots)),
        /** Whether the number will make it: a second fact beside the status, which only says if entries are in. */
        target: targets.get(r.id) ?? null,
      };
    }),
  }));
  return {
    summary: {
      total: summary.total,
      graded: summary.graded,
      byStatus: statusCounts(health),
      byTier: summary.byTier,
      weakestGoal: summary.worst,
      lastEntryAt: summary.lastEntryAt,
      openDisputes: summary.openDisputes,
    },
    timeline: overallTimeline(objectives.flatMap((o) => o.goals), now),
    objectives,
  };
}

type TimelineGoal = {
  startDate: string | null;
  dueDate: string | null;
  cadence: string | null;
  counts: PeriodCounts | null;
  runs: ReturnType<typeof runsOf> | null;
  tier: TierView | null;
};

/** Every goal on one axis: where it starts and ends, and the totals. */
function overallTimeline(goals: TimelineGoal[], now: Date) {
  const due = [...new Set(goals.map((g) => g.dueDate).filter((d): d is string => d !== null))].sort();
  // Periods logged or missed outside a goal's own dates still need room.
  const past = goals.flatMap((g) => g.runs ?? []).filter((r) => r.state === "logged" || r.state === "missing");
  const starts = [...goals.map((g) => g.startDate), ...past.map((r) => r.start)].filter((d): d is string => d !== null).sort();
  const ends = [...due, ...past.map((r) => r.end)].sort();
  const next = due.find((d) => (dayDiff(d, now) ?? -1) >= 0) ?? due.at(-1);
  const sum = (key: keyof PeriodCounts) => goals.reduce((n, g) => n + (g.counts?.[key] ?? 0), 0);
  const gradedBy = (source: TierView["source"]) => goals.filter((g) => g.tier?.source === source).length;
  return {
    start: starts[0] ?? null,
    end: ends.at(-1) ?? null,
    today: now.toISOString().slice(0, 10),
    /** To the shared due date, else to the next one. */
    daysLeft: next ? dayDiff(next, now) : null,
    /** The due date every goal has, if they all share one. `end` can be later: it reaches the end of the last period. */
    sharedDue: due.length === 1 && goals.every((g) => g.dueDate !== null) ? due[0]! : null,
    counts: { logged: sum("logged"), missing: sum("missing"), upcoming: sum("upcoming"), total: sum("total") },
    word: periodWord(goals.filter((g) => g.counts).map((g) => g.cadence)),
    gradedBy: { ai: gradedBy("ai"), manager: gradedBy("manager") },
  };
}

/** Trackers whose tool stamps an entry with today, so a past period can't be filled. */
const TODAY_ONLY: ReadonlySet<string> = new Set(["DATE_LOG", "MILESTONE", "RECURRING_MILESTONE"]);

/** Past a year of weeks, a box per period stops being readable and a result gets too big. */
const MAX_BOXES = 53;

/** get_goal: the goal's detail, how to log it, and its timeline. */
export function goalDetailView({ detail, spec, entries, files, health, tree, snapshots, now, answers, claims = [] }: {
  detail: GoalDetail;
  spec: Record<string, unknown> | null;
  /** Every saved entry, newest save first. */
  entries: RawEntry[];
  files: GoalFile[];
  health: GoalHealth;
  tree: GoalTreeView;
  snapshots: SnapshotView[];
  now: Date;
  answers?: Record<string, unknown>;
  /** What the user said about it for their manager to confirm, newest first. */
  claims?: ClaimJson[];
}) {
  // `submissions` says what these two hold, without the overwritten saves.
  const { entries: _entries, evidence: _evidence, ...rest } = detail;
  const id = detail.goal.id;
  const row = rowsById(health).get(id);
  const goal = goalsById(tree).get(id);
  const howToLog = loggingGuide(spec, { answers });
  const delegated = row ? isDelegated(row) : false;
  const periods = periodsFor(row, goal);
  const long = periods !== null && (periods.length > MAX_BOXES || row?.cadence === "daily");
  const next = periods?.find((p) => p.state === "future");
  const needsRow = (p: GoalPeriod) => p.state === "owed" || p.state === "current" || p === next;
  const canLog = (state: GoalPeriod["state"]) =>
    howToLog.logWith !== null && !delegated &&
    (state === "current" || (state === "owed" && !TODAY_ONLY.has(howToLog.tracker ?? "")));
  /** An automatic goal's saved weeks, to say how it moved. */
  const saved = row ? savedReadings(row.id, row.source ?? null, snapshots) : null;
  return {
    ...rest,
    submissions: submissionsOf(spec, entries, now.getTime(), files),
    howToLog,
    /** What Edit setup changes; null when the tracker has none. */
    settings: settingsOf(spec),
    claims,
    timeline: {
      startDate: goal?.startDate || null,
      dueDate: goal?.dueDate || null,
      today: now.toISOString().slice(0, 10),
      daysLeft: dayDiff(goal?.dueDate ?? "", now),
      word: periodWord([row?.cadence ?? null]),
      counts: periods && periodCounts(periods),
      /** Set when there are too many periods to draw one by one; `periods` then holds only those worth a row. */
      runs: long ? runsOf(periods) : null,
      periods: periods && (long ? periods.filter(needsRow) : periods).map((p) => ({ ...p, canLog: canLog(p.state) })),
      reading: readingFor(row, snapshots),
      saved,
      /** The number against its target: not the same as having logged everything. */
      target: targetStanding({ spec, entries, saved, dueDate: goal?.dueDate || null, now: now.getTime() }),
      automatic: isAutomatic(row),
      delegated,
    },
  };
}

export type GoalDetailView = ReturnType<typeof goalDetailView>;

export type ActionGroup = "plan" | "overdue" | "due_soon" | "other";

export interface NextAction {
  goalId: string | null;
  goalTitle: string | null;
  kind: "plan" | "status" | "due" | "setup" | "notifications";
  group: ActionGroup;
  /** Periods that were due with nothing logged. */
  missing?: number;
  /** For kind "plan": the completion plan's action and its date. */
  actionId?: string;
  actionTitle?: string;
  due?: string;
  late?: true;
  /** The goal's status key, for kind "status". */
  status?: string;
  /** Measured from connected tools, so there is nothing to log. */
  automatic?: true;
  message: string;
}

/** Statuses that ask the user to do something. */
const ACTIONABLE: ReadonlySet<string> = new Set<string>([
  GOAL_STATUS.BEHIND,
  GOAL_STATUS.NOT_LOGGED,
  GOAL_STATUS.NEEDS_SETUP,
  GOAL_STATUS.UNCLASSIFIED,
]);

const DUE_SOON_DAYS = 14;
const GROUPS: readonly ActionGroup[] = ["plan", "overdue", "due_soon", "other"];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const dueText = (days: number) =>
  days < 0 ? `Overdue by ${plural(-days, "day")}.` : days === 0 ? "Due today." : `Due in ${plural(days, "day")}.`;

const lateText = (days: number) => (days < 0 ? `Late by ${plural(-days, "day")}.` : dueText(days));

export type LivePlan = { status: "draft" | "active"; goals: readonly CompletionPlanGoal[] };

/** Open actions of the active plan that are late or due within two weeks, nearest first. */
const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** "Sun 27 Dec" */
const weekday = (day: string) => WEEKDAY.format(new Date(`${day}T00:00:00Z`)).replace(",", "");

function planActions(plan: LivePlan | null, titles: ReadonlyMap<string, GoalL2>, now: Date): NextAction[] {
  if (plan?.status !== "active") return [];
  return plan.goals
    .flatMap((g) => g.actions.flatMap((a) => {
      const days = a.doneAt || !a.due ? null : dayDiff(a.due, now);
      if (days === null || days > DUE_SOON_DAYS) return [];
      const action: NextAction = {
        goalId: g.goalId,
        goalTitle: titles.get(g.goalId)?.title ?? null,
        kind: "plan",
        group: "plan",
        actionId: a.id,
        actionTitle: a.title,
        due: a.due!,
        ...(days < 0 ? { late: true as const } : {}),
        // The day by name, so nobody has to work it out (a model gets it wrong).
        message: days > 1 ? `Due ${weekday(a.due!)}, in ${days} days.` : days === 1 ? "Due tomorrow." : lateText(days),
      };
      return [action];
    }))
    .sort((a, b) => a.due!.localeCompare(b.due!));
}

/** Where the plan stands, so the agent knows there is one before it suggests another. */
function planStanding(plan: LivePlan | null, actions: readonly NextAction[]) {
  if (!plan) return null;
  const all = plan.goals.flatMap((g) => g.actions);
  const done = all.filter((a) => a.doneAt).length;
  return { status: plan.status, done, open: all.length - done, late: actions.filter((a) => a.late).length };
}

/**
 * The short list a person should act on: the late and coming actions of their
 * completion plan, then periods that were missed, then goals that end within
 * two weeks with something still open, then goals that need something without
 * a date on it (their setup is missing a piece), then unread notifications. Inside a group the worst status
 * comes first (the order the Intelligence page uses), then the nearest date.
 * A goal that asks for nothing isn't listed, however soon it ends: every
 * period is logged, or it is measured from connected tools.
 */
export function whatsNext(args: {
  health: GoalHealth;
  tree: GoalTreeView;
  plan?: LivePlan | null;
  unreadNotifications: number;
  now: Date;
  limit: number;
}): { actions: NextAction[]; more: number; groups: Record<ActionGroup, number>; plan: ReturnType<typeof planStanding> } {
  const rank = (s: string | undefined) => {
    const i = SEVERITY.indexOf(s as (typeof SEVERITY)[number]);
    return i < 0 ? SEVERITY.length : i;
  };
  const rows = rowsById(args.health);
  const goals = goalsById(args.tree);
  const planned = planActions(args.plan ?? null, goals, args.now);
  const found: Array<{ action: NextAction; rank: number; days: number }> = [];

  for (const id of new Set([...rows.keys(), ...goals.keys()])) {
    const r = rows.get(id);
    const goal = goals.get(id);
    // Nothing to do on a goal someone else judges, so it is never listed.
    if (r && isDelegated(r)) continue;
    const days = dayDiff(goal?.dueDate ?? "", args.now);
    const automatic = isAutomatic(r);
    const missing = r?.logged?.owed ?? 0;
    const flagged = r !== undefined && needsUser(r);
    const untouched = !automatic && (r?.entryCount ?? 0) === 0;
    const needs = r?.needs ?? [];
    const open = !automatic && (periodsFor(r, goal)?.some((p) => p.state === "current") ?? false);
    const group: ActionGroup | null =
      missing > 0 || (days !== null && days < 0 && untouched) ? "overdue"
      : days !== null && days >= 0 && days <= DUE_SOON_DAYS && (open || untouched || flagged) ? "due_soon"
      : flagged || needs.length > 0 ? "other"
      : null;
    if (!group) continue;

    const byStatus = r !== undefined && (flagged || missing > 0);
    // Up to date, but its setup is missing something, such as a runbook link.
    const setup = !byStatus && group === "other";
    const reason = r?.statusReason ?? (missing > 0 ? `${plural(missing, periodWord([r?.cadence ?? null]))} missing` : null);
    const word = periodWord([r?.cadence ?? null]);
    const still = open ? `This ${word === "check-in" ? "period" : word} isn't logged yet. ` : "";
    found.push({
      rank: rank(r?.status),
      days: days ?? Infinity,
      action: {
        goalId: id,
        goalTitle: r?.title ?? goal?.title ?? null,
        kind: byStatus ? "status" : setup ? "setup" : "due",
        group,
        ...(byStatus ? { status: r.status } : {}),
        ...(missing > 0 ? { missing } : {}),
        ...(automatic ? { automatic: true as const } : {}),
        message: byStatus
          ? reason ? `${r.statusLabel}. ${reason}` : r.statusLabel
          : setup ? `${needs.join(". ")}.` : `${still}${dueText(days!)}`,
      },
    });
  }
  found.sort((a, b) =>
    GROUPS.indexOf(a.action.group) - GROUPS.indexOf(b.action.group) || a.rank - b.rank ||
    (a.days === b.days ? 0 : a.days - b.days));
  const actions = [...planned, ...found.map((f) => f.action)];

  if (args.unreadNotifications > 0) {
    actions.push({
      goalId: null,
      goalTitle: null,
      kind: "notifications",
      group: "other",
      message: `${plural(args.unreadNotifications, "unread notification")}.`,
    });
  }

  const count = (g: ActionGroup) => actions.filter((a) => a.group === g).length;
  const limit = Math.max(1, args.limit);
  return {
    actions: actions.slice(0, limit),
    more: Math.max(0, actions.length - limit),
    groups: { plan: count("plan"), overdue: count("overdue"), due_soon: count("due_soon"), other: count("other") },
    plan: planStanding(args.plan ?? null, planned),
  };
}
