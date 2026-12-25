/**
 * Pure analysis behind the phase 3 MCP tools: how far a goal is from its
 * next tier, whether the goal plan holds together, how the weekly
 * snapshots trend, and how this cycle compares with an archived one.
 * No IO here, so it is unit-tested directly (mcp-analysis.test.ts).
 */

import { GOAL_STATUS, goalWeightsOff, isReplacedPlanEntry, planGradingText, specCadence, sumWeights } from "@espace-devhub/shared/goal-specs";
import type { GoalCycleReportRow, GoalL1, GoalTier } from "../../db/types.js";
import type { GoalDetail, GoalHealth, GoalTreeView, RawEntry, SnapshotView } from "./data.js";
import { againstTarget, isLimit, numericTarget, manualUnit, withUnit, type TargetStanding } from "./standing.js";
import type { SavedReadings } from "./timeline.js";
import { isDelegated } from "./views.js";

export const TIER_ORDER: readonly GoalTier[] = [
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

const tierRank = (t: string | null | undefined): number =>
  t ? TIER_ORDER.indexOf(t as GoalTier) : -1;

// ─── gap to next tier ────────────────────────────────────────────────

const SCALE_KEYS: Partial<Record<GoalTier, string>> = { achieved: "achieved", over_achieved: "overAchieved", role_model: "roleModel" };

/** The number a tier starts at, when the tracker keeps one. The target is the first level's. */
function tierNumber(spec: Record<string, unknown> | null, tier: GoalTier): number | null {
  const at = Number((spec?.tierScale as Record<string, unknown> | null | undefined)?.[SCALE_KEYS[tier] ?? ""] ?? NaN);
  if (Number.isFinite(at)) return at;
  return tier === "achieved" ? (numericTarget(spec)?.value ?? null) : null;
}

/** Levels a tracker keeps only as numbers, in words, as completion-plan/plan.ts writes them. */
function scaleLadder(spec: Record<string, unknown> | null) {
  const scale = spec?.tierScale as { direction?: unknown } | null | undefined;
  if (!scale || spec?.widget === "SCORECARD") return [];
  return TIER_ORDER.flatMap((key) => {
    const at = key === "not_achieved" ? null : tierNumber(spec, key);
    return at === null ? [] : [{ key, criterion: `${withUnit(at, manualUnit(spec))} or ${scale.direction === "lower" ? "less" : "more"}` }];
  });
}

export interface TierDistance {
  have: number;
  need: number;
  /** What is still missing (or over a limit); 0 once the number is there. */
  left: number;
  /** How much of the way it is, 0 to 1. */
  share: number;
  /** "4 of 6 sessions, 2 to go." */
  text: string;
}

/** How far the goal's number is from a tier, or null when that tier isn't a number. */
function distanceTo(tier: GoalTier, spec: Record<string, unknown> | null, pace: TargetStanding | null): TierDistance | null {
  const need = tierNumber(spec, tier);
  if (!pace || need === null) return null;
  const { have, op, unit } = pace;
  const limit = isLimit(op);
  const left = Math.max(0, Math.round((limit ? have - need : need - have) * 10) / 10);
  const share = left === 0 ? 1 : limit ? need / have : Math.max(0, have / need);
  const number = againstTarget(have, { op, value: need }, unit, pace.span !== null);
  return {
    have, need, left, share: Math.round(share * 100) / 100,
    text: left === 0 ? `${number}, there already.` : `${number}, ${limit ? `${withUnit(left, unit)} too much` : `${withUnit(left, unit)} to go`}.`,
  };
}

const SPAN_NAME: Record<NonNullable<TargetStanding["span"]>, string> = {
  cycle: "So far", week: "This week", "two weeks": "These two weeks", month: "This month", quarter: "This quarter", year: "This year", period: "This period",
};

/**
 * `saved`: an automatic goal's saved weeks, which `detail` doesn't hold.
 * `number`: the goal's number against its target. With it, the gap is the one
 * every other tool and the website state; without it, the latest period's.
 */
export function gapToNextTier(
  detail: GoalDetail,
  saved: SavedReadings | null = null,
  number?: { spec: Record<string, unknown> | null; pace: TargetStanding | null },
) {
  const decided = detail.manager
    ? { tier: detail.manager.tier, by: "manager" as const, at: detail.manager.gradedAt }
    : detail.ai
      ? { tier: detail.ai.tier, by: "ai" as const, at: detail.ai.gradedAt }
      : null;
  const written = (detail.spec?.tiers ?? []).filter((t) => t.criterion && t.criterion.trim());
  const ladder = written.length > 0 ? written : scaleLadder(number?.spec ?? null);
  const pace = number?.pace ?? null;
  const windows = (detail.windows ?? []).slice(0, 4);
  const base = {
    goal: { id: detail.goal.id, title: detail.goal.title },
    currentTier: decided ? { tier: decided.tier, label: TIER_LABEL[decided.tier], decidedBy: decided.by, gradedAt: decided.at } : null,
    target: detail.spec?.target ?? null,
    recentWindows: windows,
    entryCount: detail.entryCount,
    /** What the weekly snapshots hold, oldest first, for a goal measured from connected tools. */
    savedReadings: saved,
    /** The number against its target, in the same words as get_goal. Null when the goal has no such number. */
    pace,
    /** Measured from GitHub, GitLab, Jira or CI: nothing to log by hand. */
    automatic: Boolean(detail.spec?.source),
  };

  if (ladder.length === 0) {
    return {
      ...base,
      hasLadder: false,
      nextTier: null,
      message:
        "This goal has no tier criteria yet. Set up its tracker on the Goals page so each tier says what it takes.",
    };
  }

  const currentRank = decided ? tierRank(decided.tier) : 0;
  if (decided && currentRank >= TIER_ORDER.length - 1) {
    return {
      ...base,
      hasLadder: true,
      ladder: ladder.map((t) => ({ tier: t.key, label: TIER_LABEL[t.key], criterion: t.criterion })),
      nextTier: null,
      message: "Already at the top tier. Keep logging so the grade holds.",
    };
  }

  // Ungraded counts as not achieved: the first rung to reach is Achieved.
  const next = ladder.find((t) => tierRank(t.key) > currentRank) ?? null;
  const latest = windows[0] ?? null;
  const t = detail.spec?.target ?? null;
  let numericGap: { window: string; logged: number; target: number; remaining: number; unit: string | null } | null = null;
  if (pace && !isLimit(pace.op)) {
    numericGap = {
      window: pace.span ? SPAN_NAME[pace.span] : (saved?.weeks.at(-1)?.week.split("-")[0] ?? "Now"),
      logged: pace.have,
      target: pace.need,
      remaining: Math.max(0, Math.round((pace.need - pace.have) * 100) / 100),
      unit: pace.unit || null,
    };
  } else if (!number && latest && t && latest.total !== null && (t.op === ">=" || t.op === ">")) {
    numericGap = {
      window: latest.label,
      logged: latest.total,
      target: t.value,
      remaining: Math.max(0, Math.round((t.value - latest.total) * 100) / 100),
      unit: latest.unit,
    };
  }

  return {
    ...base,
    hasLadder: true,
    ladder: ladder.map((x) => ({ tier: x.key, label: TIER_LABEL[x.key], criterion: x.criterion })),
    nextTier: next ? { tier: next.key, label: TIER_LABEL[next.key], criterion: next.criterion } : null,
    numericGap,
    /** How far the number is from the next tier itself; null when that tier is described in words only. */
    toNextTier: next ? distanceTo(next.key, number?.spec ?? null, pace) : null,
    message: !decided
      ? "Not graded yet. Compare the readings with the next tier's criterion."
      : next
        ? `At ${TIER_LABEL[decided.tier]}. ${TIER_LABEL[next.key]} needs: ${next.criterion}`
        : "No higher tier is defined for this goal.",
  };
}

type Gap = ReturnType<typeof gapToNextTier>;

/**
 * Every goal by how close it is to its next tier: the ones whose number is
 * there already, then by how much of the way they are. A tier that is only
 * words can't be measured, so those goals come last and say so.
 */
export function closestToNextTier(gaps: readonly Gap[]) {
  const rows = gaps.flatMap((g) => {
    if (!g.nextTier) return [];
    const distance = ("toNextTier" in g && g.toNextTier) || null;
    return [{
      id: g.goal.id, title: g.goal.title, currentTier: g.currentTier?.label ?? null,
      nextTier: g.nextTier.label, criterion: g.nextTier.criterion,
      pace: g.pace?.text ?? null, automatic: g.automatic, distance,
    }];
  });
  rows.sort((a, b) => (b.distance?.share ?? -1) - (a.distance?.share ?? -1));
  return {
    goals: rows,
    atTop: gaps.filter((g) => g.hasLadder && !g.nextTier).map((g) => g.goal.title),
    noTiers: gaps.filter((g) => !g.hasLadder).map((g) => ({ id: g.goal.id, title: g.goal.title, pace: g.pace?.text ?? null })),
  };
}

export function gapText(g: Gap): string {
  return [
    `${g.goal.title}: ${g.currentTier ? `${g.currentTier.label}, graded by ${g.currentTier.decidedBy === "ai" ? "AI" : "the manager"}` : "not graded yet"}.`,
    g.nextTier ? `Next, ${g.nextTier.label}: ${g.nextTier.criterion}` : g.message,
    g.pace?.text,
    "toNextTier" in g && g.toNextTier && g.nextTier?.tier !== "achieved" && `To ${g.nextTier?.label}: ${g.toNextTier.text}`,
    g.savedReadings?.note,
    g.savedReadings && g.savedReadings.weeks.length > 1 &&
      `By week: ${g.savedReadings.weeks.slice(-13).map((w) => `${w.week.split("-")[0]} ${w.text}`).join(", ")}.`,
  ].filter(Boolean).join("\n");
}

export function closestText({ goals, atTop, noTiers }: ReturnType<typeof closestToNextTier>): string {
  const line = (g: (typeof goals)[number]) =>
    `- ${g.title}: ${g.currentTier ?? "not graded yet"}, next ${g.nextTier}. ${g.distance ? g.distance.text : "No number to measure it by."} Needs: ${g.criterion}`;
  const measured = goals.filter((g) => g.distance);
  const words = goals.filter((g) => !g.distance);
  const held = noTiers.filter((g) => g.pace);
  const bare = noTiers.filter((g) => !g.pace);
  return [
    goals.length === 0 ? "No goal has a higher tier to reach." : null,
    measured.length > 0 && ["Closest first, by the goal's own number:", ...measured.map(line)].join("\n"),
    words.length > 0 && ["Described in words, so not ranked:", ...words.map(line)].join("\n"),
    atTop.length > 0 && `At the top or with no higher tier: ${atTop.join(", ")}.`,
    held.length > 0 && ["A target but no tiers, so only how it stands against the target:", ...held.map((g) => `- ${g.title}: ${g.pace}`)].join("\n"),
    bare.length > 0 && `No tier criteria yet: ${bare.map((g) => g.title).join(", ")}.`,
  ].filter(Boolean).join("\n");
}

// ─── plan check ──────────────────────────────────────────────────────

export type PlanSeverity = "fix" | "check" | "tip";

export interface PlanIssue {
  severity: PlanSeverity;
  level: "plan" | "objective" | "goal";
  goalId: string | null;
  title: string | null;
  issue: string;
  /** Set for the problems a guided step fixes in its own way. */
  kind?: "weights" | "tracker";
}

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Structural problems in the user's own goal plan: weights that don't add
 * up, dates that are missing, inverted or past, goals without a tracker,
 * and goals too vague for the AI to judge. Shared goals are the manager's
 * to fix and are left out.
 */
export function checkGoalPlan(args: { tree: GoalTreeView; health: GoalHealth; now: Date }): {
  ok: boolean;
  counts: Record<PlanSeverity, number>;
  issues: PlanIssue[];
} {
  const { tree, health, now } = args;
  const today = now.toISOString().slice(0, 10);
  const issues: PlanIssue[] = [];
  const l1s: GoalL1[] = tree.l1s;

  if (l1s.length === 0) {
    issues.push({ severity: "fix", level: "plan", goalId: null, title: null, issue: "There are no goals yet. Create objectives and goals first." });
  }

  const l1Sum = sumWeights(l1s);
  if (l1s.length > 0 && l1Sum !== 100) {
    issues.push({ severity: "fix", level: "plan", goalId: null, title: null, issue: `Objective weights add up to ${l1Sum}, not 100.`, kind: "weights" });
  }

  const status = new Map<string, { status: string; reason: string | null }>();
  for (const g of health.groups) {
    for (const r of g.goals) if (!isDelegated(r)) status.set(r.id, { status: r.status, reason: r.statusReason });
  }

  for (const l1 of l1s) {
    const l2s = l1.l2s ?? [];
    if (l2s.length === 0) {
      issues.push({ severity: "check", level: "objective", goalId: l1.id, title: l1.title, issue: "Objective has no goals under it." });
      continue;
    }
    const l2Sum = goalWeightsOff(l1, l1s);
    if (l2Sum !== null) {
      issues.push({ severity: "fix", level: "objective", goalId: l1.id, title: l1.title, issue: `Goal weights in this objective add up to ${l2Sum}, not 100.`, kind: "weights" });
    }
    for (const l2 of l2s) {
      const at = (issue: string, severity: PlanSeverity, kind?: PlanIssue["kind"]) =>
        issues.push({ severity, level: "goal", goalId: l2.id, title: l2.title, issue, ...(kind ? { kind } : {}) });
      const hasDue = isoDay.test(l2.dueDate ?? "");
      const hasStart = isoDay.test(l2.startDate ?? "");
      if (!hasDue) at("No due date.", "check");
      if (hasDue && hasStart && l2.startDate > l2.dueDate) at("Start date is after the due date.", "fix");
      if (hasDue && l2.dueDate < today) at(`Due date ${l2.dueDate} has passed.`, "check");
      if (!(l2.description ?? "").trim() && !(l2.rubric ?? "").trim()) {
        at("No description or rubric, so the AI and your manager have little to grade against.", "tip");
      }
      const s = status.get(l2.id);
      if (s && (s.status === GOAL_STATUS.UNCLASSIFIED || s.status === GOAL_STATUS.NEEDS_SETUP)) {
        at(
          s.status === GOAL_STATUS.UNCLASSIFIED
            ? "No tracker yet, so progress isn't measured. Set one up on the Goals page."
            : `Tracker needs setup${s.reason ? `: ${s.reason}` : "."}`,
          "fix",
          "tracker",
        );
      }
    }
  }

  const order: Record<PlanSeverity, number> = { fix: 0, check: 1, tip: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);
  const counts = { fix: 0, check: 0, tip: 0 } as Record<PlanSeverity, number>;
  for (const i of issues) counts[i.severity] += 1;
  return { ok: counts.fix === 0 && counts.check === 0, counts, issues };
}

// ─── progress report ─────────────────────────────────────────────────

const HEADLINE = ["merged", "reviews", "turnaround", "linkage", "rounds"] as const;

interface ReadingLike {
  cumulative?: unknown;
  weekContribution?: unknown;
  windowMet?: unknown;
  onPace?: unknown;
  cadenceWindow?: unknown;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

/** Trend over weekly snapshots (given newest first, as list_snapshots returns them). */
export function progressReport(args: { snapshots: SnapshotView[]; tree: GoalTreeView }) {
  const weeks = [...args.snapshots].reverse();
  if (weeks.length === 0) {
    return {
      weeks: 0,
      message: "No snapshots yet. They are captured when the dashboard is opened, and weekly by the scheduler.",
    };
  }
  const titles = new Map<string, string>();
  for (const l1 of [...args.tree.l1s, ...args.tree.assigned]) {
    for (const l2 of l1.l2s ?? []) titles.set(l2.id, l2.title);
  }

  // A partial week was frozen without the delivery metrics: its zeros mean "not measured".
  const headline = {} as Record<(typeof HEADLINE)[number], { first: number; last: number; change: number; series: Array<number | null> }>;
  for (const k of HEADLINE) {
    const series = weeks.map((w) => (w.partial ? null : Number(w.metrics[k]) || 0));
    const known = series.filter((v): v is number => v !== null);
    const first = known[0] ?? 0;
    const last = known[known.length - 1] ?? 0;
    headline[k] = { first, last, change: Math.round((last - first) * 100) / 100, series };
  }

  const goalIds = new Set<string>();
  for (const w of weeks) for (const id of Object.keys(w.goalReadings ?? {})) goalIds.add(id);
  const goals = [...goalIds].map((id) => {
    const series = weeks.map((w) => {
      const r = (w.goalReadings?.[id] ?? null) as ReadingLike | null;
      return {
        week: w.week,
        added: r ? num(r.weekContribution) : null,
        cumulative: r ? num(r.cumulative) : null,
        onPace: r ? bool(r.onPace) : null,
        windowMet: r ? bool(r.windowMet) : null,
      };
    });
    const present = series.filter((s) => s.added !== null || s.cumulative !== null);
    const latest = present[present.length - 1] ?? null;
    return {
      goalId: id,
      title: titles.get(id) ?? null,
      weeksWithReadings: present.length,
      weeksOnPace: series.filter((s) => s.onPace === true).length,
      weeksBehindPace: series.filter((s) => s.onPace === false).length,
      latest,
      series,
    };
  });
  goals.sort((a, b) => b.weeksBehindPace - a.weeksBehindPace);

  return {
    weeks: weeks.length,
    from: weeks[0]!.week,
    to: weeks[weeks.length - 1]!.week,
    partialWeeks: weeks.filter((w) => w.partial).map((w) => w.week),
    headline,
    goals,
  };
}

// ─── cycle comparison ────────────────────────────────────────────────

export interface CycleArchiveView {
  id: string;
  label: string;
  archivedAt: string;
  l1s: GoalL1[];
  report: Record<string, GoalCycleReportRow> | null;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

function tierCounts(tiers: Array<string | null>) {
  const out: Record<string, number> = { not_achieved: 0, achieved: 0, over_achieved: 0, role_model: 0, ungraded: 0 };
  for (const t of tiers) out[t && t in out ? t : "ungraded"] += 1;
  return out;
}

/**
 * This cycle against an archived one. Goals are matched by code, then by
 * title (an import gives goals new ids), and each match says whether the
 * tier went up, down or held.
 */
export function compareCycles(args: { archive: CycleArchiveView; tree: GoalTreeView; health: GoalHealth }) {
  const { archive, tree, health } = args;
  const nowTier = new Map<string, string | null>();
  for (const g of health.groups) for (const r of g.goals) nowTier.set(r.id, r.tier?.tier ?? null);

  type Row = { id: string; code: string; title: string; objective: string };
  const flatten = (l1s: GoalL1[]): Row[] =>
    l1s.flatMap((l1) => (l1.l2s ?? []).map((l2) => ({ id: l2.id, code: l2.code, title: l2.title, objective: l1.title })));
  const before = flatten(archive.l1s);
  const after = flatten(tree.l1s);

  const byCode = new Map<string, Row>();
  const byTitle = new Map<string, Row>();
  for (const r of before) {
    if (r.code.trim()) byCode.set(norm(r.code), r);
    byTitle.set(norm(r.title), r);
  }

  const used = new Set<string>();
  const matched: Array<{ title: string; then: string | null; now: string | null; change: "up" | "down" | "same" | "unknown" }> = [];
  const added: string[] = [];
  for (const r of after) {
    const prev = (r.code.trim() && byCode.get(norm(r.code))) || byTitle.get(norm(r.title));
    if (!prev || used.has(prev.id)) {
      added.push(r.title);
      continue;
    }
    used.add(prev.id);
    const then = archive.report?.[prev.id]?.tier ?? null;
    const now = nowTier.get(r.id) ?? null;
    const change =
      then === null || now === null ? "unknown" : tierRank(now) > tierRank(then) ? "up" : tierRank(now) < tierRank(then) ? "down" : "same";
    matched.push({ title: r.title, then, now, change });
  }
  const dropped = before.filter((r) => !used.has(r.id)).map((r) => r.title);

  return {
    archive: { id: archive.id, label: archive.label, archivedAt: archive.archivedAt, hasReportCard: archive.report !== null },
    then: { objectives: archive.l1s.length, goals: before.length, tiers: tierCounts(before.map((r) => archive.report?.[r.id]?.tier ?? null)) },
    now: { objectives: tree.l1s.length, goals: after.length, tiers: tierCounts(after.map((r) => nowTier.get(r.id) ?? null)) },
    carriedOver: matched,
    newThisCycle: added,
    notCarriedOver: dropped,
  };
}

// ─── tier grading input ──────────────────────────────────────────────

/** The ladder in the grader's shape, from the goal's projected spec. */
export function tierLadderFor(detail: GoalDetail) {
  const pick = (k: GoalTier) => detail.spec?.tiers?.find((t) => t.key === k)?.criterion ?? null;
  return {
    notAchieved: pick("not_achieved"),
    achieved: pick("achieved"),
    overAchieved: pick("over_achieved"),
    roleModel: pick("role_model"),
  };
}

/**
 * A compact text summary of a goal's data for the tier grader: target,
 * per-window totals, the latest entries and evidence. Bounded to the
 * grader's 8,000-character input.
 */
export function tierDataSummary(detail: GoalDetail, max = 8_000): string {
  const lines: string[] = [];
  const t = detail.spec?.target;
  if (t) lines.push(`Target: ${t.op} ${t.value}${t.period ? ` per ${t.period}` : ""}${detail.spec?.unit ? ` ${detail.spec.unit}` : ""}`);
  if (detail.spec?.cadence) lines.push(`Cadence: ${detail.spec.cadence}`);
  lines.push(`Entries logged: ${detail.entryCount}`);
  if (detail.windows && detail.windows.length > 0) {
    lines.push("", "Per period (newest first):");
    for (const w of detail.windows.slice(0, 26)) {
      lines.push(`- ${w.label}: ${w.total ?? "-"}${w.unit ? ` ${w.unit}` : ""} (${w.entries} ${w.entries === 1 ? "entry" : "entries"})`);
    }
  }
  if (detail.entries.length > 0) {
    lines.push("", "Latest entries:");
    for (const e of detail.entries.slice(0, 20)) {
      const cells = e.cells
        .map((c) => `${c.label}: ${c.value ?? ""}${c.unit ? ` ${c.unit}` : ""}`)
        .join("; ");
      lines.push(`- ${e.ts.slice(0, 10)}${e.periodKey ? ` [${e.periodKey}]` : ""}: ${cells}${e.note ? ` (note: ${e.note})` : ""}`);
    }
  }
  if (detail.evidence.length > 0) {
    lines.push("", "Evidence:");
    for (const ev of detail.evidence.slice(0, 15)) lines.push(`- ${ev.ts.slice(0, 10)}: ${ev.text}`);
  }
  const out = lines.join("\n");
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

/**
 * The grader's data for a plan: the same per-period summary the website
 * grades on. `entries` newest first, as goalInputs returns them.
 */
export function planDataSummary(spec: Record<string, unknown>, entries: RawEntry[], now: number, max = 8_000): string {
  const cadence = specCadence(spec);
  const notes = entries
    .filter((e) => e.note?.trim() && !isReplacedPlanEntry(e, cadence))
    .slice(0, 6)
    .map((e) => `- ${new Date(e.ts).toISOString().slice(0, 10)}: ${e.note!.trim().slice(0, 240)}`);
  const out = [
    planGradingText(spec, [...entries].reverse(), now) || "Nothing logged yet.",
    ...(notes.length > 0 ? ["Notes:", ...notes] : []),
  ].join("\n");
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}
