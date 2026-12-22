/**
 * Pure shaping for MCP tool results — turns the app's stored shapes into
 * compact JSON an assistant can read. No IO here, so it is unit-tested
 * directly (views.test.ts).
 */

import { GOAL_STATUS, SEVERITY } from "@espace-devhub/shared/goal-specs";
import type { GoalL1 } from "../../db/types.js";
import type { GoalHealth, GoalTreeView } from "./data.js";

export interface GoalListItem {
  id: string;
  code: string;
  title: string;
  weightage: number;
  priority: string;
  startDate: string;
  dueDate: string;
}

export interface ObjectiveListItem {
  id: string;
  code: string;
  title: string;
  category: string;
  weightage: number;
  goals: GoalListItem[];
}

function objectiveView(l1: GoalL1): ObjectiveListItem {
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
    })),
  };
}

export function goalListView(tree: GoalTreeView, includeShared: boolean) {
  const objectives = tree.l1s.map(objectiveView);
  const shared = includeShared ? tree.assigned.flatMap((l1) => objectiveView(l1).goals) : [];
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

export function goalHealthView(health: GoalHealth) {
  const { summary } = health;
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
    objectives: health.groups.map((g) => ({
      id: g.l1.id,
      title: g.l1.title,
      goals: g.goals.map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        status: isDelegated(r) ? "delegated" : r.status,
        statusLabel: isDelegated(r) ? "Delegated" : r.statusLabel,
        reason: r.statusReason,
        cadence: r.cadence,
        entries: r.entryCount,
        lastActivityAt: r.lastActivityAt,
        tier: r.tier ? { tier: r.tier.tier, source: r.tier.source, gradedAt: r.tier.gradedAt } : null,
      })),
    })),
  };
}

export interface NextAction {
  goalId: string | null;
  goalTitle: string | null;
  kind: "status" | "due" | "notifications";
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
const DAY_MS = 24 * 60 * 60 * 1000;

function dayDiff(isoDate: string, now: Date): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const due = Date.UTC(
    Number(isoDate.slice(0, 4)),
    Number(isoDate.slice(5, 7)) - 1,
    Number(isoDate.slice(8, 10)),
  );
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((due - today) / DAY_MS);
}

/**
 * The short list a person should act on: goals that need attention
 * (worst status first, the same severity order the Intelligence page
 * uses), then goals due within two weeks or overdue, then unread
 * notifications. Each goal appears at most once.
 */
export function whatsNext(args: {
  health: GoalHealth;
  tree: GoalTreeView;
  unreadNotifications: number;
  now: Date;
  limit: number;
}): { actions: NextAction[]; more: number } {
  const rank = (s: string) => {
    const i = SEVERITY.indexOf(s as (typeof SEVERITY)[number]);
    return i < 0 ? SEVERITY.length : i;
  };
  // Nothing to do on a goal someone else judges, so it is never listed.
  const seen = new Set<string>(args.health.groups.flatMap((g) => g.goals).filter(isDelegated).map((r) => r.id));
  const actions: NextAction[] = [];

  const automaticIds = new Set(
    args.health.groups.flatMap((g) => g.goals).filter((r) => r.variant === "auto").map((r) => r.id),
  );
  const automatic = (id: string) => (automaticIds.has(id) ? { automatic: true as const } : {});

  const flagged = args.health.groups
    .flatMap((g) => g.goals)
    .filter(needsUser)
    .sort((a, b) => rank(a.status) - rank(b.status));
  for (const r of flagged) {
    seen.add(r.id);
    actions.push({
      goalId: r.id,
      goalTitle: r.title,
      kind: "status",
      status: r.status,
      ...automatic(r.id),
      message: r.statusReason ? `${r.statusLabel}. ${r.statusReason}` : r.statusLabel,
    });
  }

  const due: Array<{ id: string; title: string; days: number }> = [];
  for (const l1 of [...args.tree.l1s, ...args.tree.assigned]) {
    for (const l2 of l1.l2s ?? []) {
      const days = dayDiff(l2.dueDate, args.now);
      if (days === null || days > DUE_SOON_DAYS || seen.has(l2.id)) continue;
      due.push({ id: l2.id, title: l2.title, days });
    }
  }
  due.sort((a, b) => a.days - b.days);
  for (const d of due) {
    seen.add(d.id);
    actions.push({
      goalId: d.id,
      goalTitle: d.title,
      kind: "due",
      ...automatic(d.id),
      message:
        d.days < 0
          ? `Overdue by ${-d.days} day${d.days === -1 ? "" : "s"}.`
          : d.days === 0
            ? "Due today."
            : `Due in ${d.days} day${d.days === 1 ? "" : "s"}.`,
    });
  }

  if (args.unreadNotifications > 0) {
    actions.push({
      goalId: null,
      goalTitle: null,
      kind: "notifications",
      message: `${args.unreadNotifications} unread notification${args.unreadNotifications === 1 ? "" : "s"}.`,
    });
  }

  const limit = Math.max(1, args.limit);
  return { actions: actions.slice(0, limit), more: Math.max(0, actions.length - limit) };
}
