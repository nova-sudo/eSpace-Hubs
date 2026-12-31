/**
 * Pure shaping for the manager tools: who needs the manager first and why,
 * one person's board, and the queue of things waiting on the manager. The
 * ranking follows the website's Team page (manager-team-page.jsx), plus approvals.
 */

import { SEVERITY } from "@espace-devhub/shared/goal-specs";
import type { User } from "../../db/types.js";
import { appOrigin } from "../../lib/app-url.js";
import type { PublicEvidenceFile } from "../goal-evidence/files.js";
import type { TeamClaim } from "../goal-claims/service.js";
import type { GoalDeliverables } from "../manager/deliverables-data.js";
import { claimRow, type ClaimRow } from "./manager-action-views.js";
import type { Grades, PendingApproval, ReportTrend, TeamGoalDetail, TeamGradingProgress, TeamHealth } from "./team-data.js";

type Goal = TeamHealth["groups"][number]["goals"][number];

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const goalsOf = (h: TeamHealth): Goal[] => h.groups.flatMap((g) => g.goals);
/** Judging this goal was handed to the manager and they haven't graded it. */
const awaitsJudgement = (g: Goal) => g.delegatedJudge === "manager" && g.tier?.source !== "manager";
const severity = (status: string) => {
  const i = SEVERITY.indexOf(status as (typeof SEVERITY)[number]);
  return i < 0 ? SEVERITY.length : i;
};

/** Why this person needs the manager, most pressing first. Empty when nothing does. */
export function attentionReasons(h: TeamHealth, approvals: number): string[] {
  const s = h.summary;
  const behind = s.byStatus.behind ?? 0;
  const toJudge = goalsOf(h).filter(awaitsJudgement).length;
  return [
    s.openDisputes ? count(s.openDisputes, "disputed grade") : null,
    approvals ? `${count(approvals, "tracker")} to approve` : null,
    s.packet?.state === "new" ? "new review packet" : null,
    behind ? `${count(behind, "goal")} behind` : null,
    toJudge ? `${count(toJudge, "goal")} for you to judge` : null,
  ].filter((r): r is string => r !== null);
}

function needRank(h: TeamHealth, approvals: number): number {
  const s = h.summary;
  return (
    s.openDisputes * 100 +
    (approvals > 0 || s.packet?.state === "new" ? 50 : 0) +
    (s.byStatus.behind ?? 0) * 10 +
    (goalsOf(h).some(awaitsJudgement) ? 5 : 0) +
    (s.worst?.status === "not-logged" ? 1 : 0)
  );
}

function personCard(h: TeamHealth) {
  const { id, displayName, role, department, level } = h.user;
  return { id, name: displayName, role, department, level };
}

function statsOf(h: TeamHealth) {
  const s = h.summary;
  return {
    goals: s.total,
    behind: s.byStatus.behind ?? 0,
    needsSetup: s.needsSetup,
    noTracker: s.noTracker,
    byStatus: s.byStatus,
    byTier: s.byTier,
    lastEntryAt: s.lastEntryAt,
    weakestGoal: s.worst,
    packet: s.packet,
  };
}

export function teamOverviewView(
  health: TeamHealth[],
  approvals: PendingApproval[],
  progress: TeamGradingProgress,
) {
  const approvalsFor = (id: string) => approvals.filter((a) => a.user.id === id).length;
  const graded = new Map(progress.reports.map((r) => [r.id, r]));
  const people = [...health]
    .sort(
      (a, b) =>
        needRank(b, approvalsFor(b.user.id)) - needRank(a, approvalsFor(a.user.id)) ||
        a.user.displayName.localeCompare(b.user.displayName),
    )
    .map((h) => ({
      ...personCard(h),
      needsYou: attentionReasons(h, approvalsFor(h.user.id)),
      ...statsOf(h),
      gradedByYou: graded.get(h.user.id)?.graded ?? 0,
    }));
  const sum = (f: (p: (typeof people)[number]) => number) => people.reduce((n, p) => n + f(p), 0);
  return {
    totals: {
      people: people.length,
      needAttention: people.filter((p) => p.needsYou.length > 0).length,
      goals: sum((p) => p.goals),
      behind: sum((p) => p.behind),
      gradedByYou: progress.totals.graded,
      gradingPeriod: progress.periodKey,
      waitingOnYou: waitingView(health, approvals).total,
    },
    people,
  };
}

export function teamMemberView(h: TeamHealth, approvals: PendingApproval[], trend: ReportTrend) {
  const mine = approvals.filter((a) => a.user.id === h.user.id);
  const pending = new Set(mine.map((a) => a.goal.id));
  return {
    person: personCard(h),
    needsYou: attentionReasons(h, mine.length),
    summary: statsOf(h),
    objectives: h.groups.map((g) => ({
      id: g.l1.id,
      title: g.l1.title,
      weightage: g.l1.weightage,
      goals: [...g.goals]
        .sort((a, b) => severity(a.status) - severity(b.status))
        .map((r) => ({
          id: r.id,
          code: r.code,
          title: r.title,
          status: r.status,
          statusLabel: r.statusLabel,
          tone: r.statusTone,
          reason: r.statusReason,
          logged: r.logged,
          cadence: r.cadence,
          entries: r.entryCount,
          lastActivityAt: r.lastActivityAt,
          reading: r.reading,
          readingAsOf: r.readingAsOf,
          tier: r.tier
            ? {
                tier: r.tier.tier,
                source: r.tier.source,
                gradedAt: r.tier.gradedAt,
                disputed: Boolean(r.tier.ack?.disagree),
              }
            : null,
          aiTier: r.aiTier,
          awaitingApproval: pending.has(r.id),
          awaitingYourJudgement: awaitsJudgement(r),
        })),
    })),
    weeklyTrend: trend,
  };
}

/** One goal in depth, with what a decision on it needs: the grade's id and period. */
export function teamGoalView(user: Pick<User, "_id" | "displayName">, detail: TeamGoalDetail, grades: Grades, approvals: PendingApproval[]) {
  const id = user._id.toHexString();
  return {
    person: { id, name: user.displayName },
    ...detail,
    gradeId: grades.current?.eventId ?? null,
    gradePeriod: grades.current?.periodKey ?? null,
    gradeHistory: grades.history,
    awaitingApproval: approvals.some((a) => a.user.id === id && a.goal.id === detail.goal.id),
  };
}

export type WaitingKind = "dispute" | "approval" | "packet" | "judgement" | "claim";

export interface WaitingItem {
  kind: WaitingKind;
  person: { id: string; name: string };
  /** Null for a review packet, which covers the whole cycle. */
  goal: { id: string; title: string } | null;
  since: string | null;
  detail: string;
  packetId?: string;
  /** For kind "claim": what to answer with decide_claim. */
  claim?: ClaimRow;
}

/** Everything waiting on the manager: by kind, then the longest wait first. */
export function waitingView(health: TeamHealth[], approvals: PendingApproval[], claims: TeamClaim[] = []) {
  const items: WaitingItem[] = [];
  for (const h of health) {
    const person = { id: h.user.id, name: h.user.displayName };
    for (const g of goalsOf(h)) {
      const goal = { id: g.id, title: g.title };
      const ack = g.tier?.ack;
      if (ack?.disagree) {
        items.push({ kind: "dispute", person, goal, since: ack.at, detail: ack.note || "Disagrees with your grade." });
      }
      if (awaitsJudgement(g)) {
        items.push({ kind: "judgement", person, goal, since: null, detail: "This goal is yours to judge" });
      }
    }
    if (h.summary.packet?.state === "new") {
      const { id, submittedAt } = h.summary.packet;
      items.push({ kind: "packet", person, goal: null, since: submittedAt, detail: "Review packet you haven't opened", packetId: id });
    }
  }
  for (const a of approvals) {
    items.push({
      kind: "approval",
      person: { id: a.user.id, name: a.user.displayName },
      goal: { id: a.goal.id, title: a.goal.title },
      since: a.submittedAt === null ? null : new Date(a.submittedAt).toISOString(),
      detail: "New tracker needs your approval",
    });
  }
  for (const c of claims) {
    items.push({
      kind: "claim",
      person: { id: c.user.id, name: c.user.displayName },
      goal: c.goal,
      since: c.createdAt,
      detail: c.subjectLabel,
      claim: claimRow(c),
    });
  }
  const order: WaitingKind[] = ["dispute", "approval", "claim", "packet", "judgement"];
  items.sort(
    (a, b) =>
      order.indexOf(a.kind) - order.indexOf(b.kind) ||
      (a.since ?? "9999").localeCompare(b.since ?? "9999") ||
      a.person.name.localeCompare(b.person.name),
  );
  const of = (k: WaitingKind) => items.filter((i) => i.kind === k).length;
  return {
    total: items.length,
    counts: { disputes: of("dispute"), approvals: of("approval"), packets: of("packet"), judgements: of("judgement"), claims: of("claim") },
    items,
  };
}

/** Older periods are dropped past this, so the assistant always gets a whole answer. */
const MAX_DELIVERABLES_CHARS = 32_000;

/** The page on the website that shows a goal's deliverables; with a file, that file is open. */
export function deliverablesUrl(userId: string, goalId: string, fileId?: string): string {
  const page = `${appOrigin()}/manager/employees/${encodeURIComponent(userId)}/goals/${encodeURIComponent(goalId)}`;
  return fileId ? `${page}?file=${encodeURIComponent(fileId)}` : page;
}

/** What someone handed in for a goal, with an id and a link for every file. */
export function teamDeliverablesView(user: Pick<User, "_id" | "displayName">, data: GoalDeliverables) {
  const id = user._id.toHexString();
  const fileOf = (f: PublicEvidenceFile) => ({
    id: f.id, name: f.name, size: f.size, uploadedAt: f.uploadedAt, link: deliverablesUrl(id, data.goal.id, f.id),
  });
  const periods = data.periods.map((p) => ({
    key: p.key, label: p.label, title: p.title, start: p.start, end: p.end, state: p.state, late: p.late,
    askedFor: p.due, dueOn: p.dueOn, handedInAt: p.handedInAt, summary: p.summary,
    total: p.total, unit: p.unit,
    wrote: p.fields.map((f) => ({ label: f.label, text: [f.value, f.evidence].filter(Boolean).join(" ") })),
    items: p.items, note: p.note,
    files: p.files.map(fileOf),
  }));
  let chars = 0;
  const kept = periods.filter((p, i) => (chars += JSON.stringify(p).length) <= MAX_DELIVERABLES_CHARS || i === 0);
  return {
    person: { id, name: user.displayName },
    goal: data.goal,
    link: deliverablesUrl(id, data.goal.id),
    counts: data.counts,
    periods: kept,
    /** Older periods left out here; they are on the page. */
    earlier: periods.length - kept.length,
    otherFiles: data.otherFiles.map(fileOf),
  };
}
