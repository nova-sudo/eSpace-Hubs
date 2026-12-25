/**
 * The rules of the Goal Completion Plan: what each goal can aim for, the
 * first actions towards it, and what a save keeps. The website
 * (service.ts) and the chat tools (mcp/process-tools.ts) both use them.
 * Pure; unit-tested in completion-plan.test.ts and mcp-processes.test.ts.
 */

import { createHash, randomUUID } from "node:crypto";
import type { CompletionPlanGoal, GoalL2, GoalTier, GuidedProgress } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import { projectSpec } from "../manager/goal-detail.js";
import { gapToNextTier, TIER_ORDER } from "../mcp/analysis.js";
import type { EvidenceView, GoalDetail, GoalHealth, GoalTreeView, GuidedView } from "../mcp/data.js";
import type { PlanCandidate, PlanGoal } from "../mcp/process-model.js";

export type StoredPlan = NonNullable<GuidedProgress["plan"]>;
type Spec = Record<string, unknown>;

/** What a plan is made from. */
export interface PlanFacts {
  now: Date;
  tree: GoalTreeView;
  health: GoalHealth;
  /** Tracker per goal id, for every goal that has one. */
  specs: ReadonlyMap<string, Spec>;
  /** Goals whose tracker still has required questions open. */
  questions: readonly string[];
  evidence: readonly EvidenceView[];
  guided: GuidedView;
}

/** One goal as a save sends it. An action without an id is new. */
export interface PlanGoalInput {
  goalId: string;
  tier: GoalTier;
  actions: Array<{ id?: string; title: string; due?: string | null; done?: boolean }>;
}

/** A goal the plan can't include, and why. */
export interface UnplannableGoal {
  goalId: string;
  title: string;
  reason: "no_levels" | "top_tier";
}

export const PLAN_LIMITS = { goals: 50, actionsPerGoal: 20, title: 300 } as const;
export const PLAN_TIERS = ["achieved", "over_achieved", "role_model"] as const satisfies readonly GoalTier[];

export const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const listed = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export const allGoals = (tree: GoalTreeView): GoalL2[] => [...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []);
export const goalTitles = (tree: GoalTreeView) => new Map(allGoals(tree).map((g) => [g.id, g.title]));

/** The stored plan, without goals that no longer exist. */
export function livePlan(guided: GuidedView, tree: GoalTreeView): { status: "draft" | "active"; goals: CompletionPlanGoal[] } | null {
  if (!guided.plan) return null;
  const ids = new Set(allGoals(tree).map((g) => g.id));
  const goals = guided.plan.goals.filter((g) => ids.has(g.goalId));
  return goals.length > 0 ? { status: guided.plan.status, goals } : null;
}

/** Plan goals as the page and the card show them. */
export function planGoalsView(goals: readonly CompletionPlanGoal[], tree: GoalTreeView): PlanGoal[] {
  const titles = goalTitles(tree);
  return goals.map((g) => ({
    goalId: g.goalId,
    title: titles.get(g.goalId) ?? "",
    tier: g.tier,
    actions: g.actions.map((a) => ({ id: a.id, title: a.title, due: a.due, done: a.doneAt !== null })),
  }));
}

/** Changes whenever anything in the stored plan does; null = no plan. */
export const planVersion = (plan: StoredPlan | undefined): string | null =>
  plan ? createHash("sha256").update(JSON.stringify(plan)).digest("hex").slice(0, 32) : null;

const SCALE_KEYS = { achieved: "achieved", over_achieved: "overAchieved", role_model: "roleModel" } as const;

/**
 * Levels a tracker keeps only as numbers (`tierScale`), in words: "2 rounds or
 * less". The same wording as the website's `tierRangeText`. A scorecard is
 * graded on its parts, so numbers on one are not its levels (as in use-goal-tier.js).
 */
function scaleLevels(spec: Spec): PlanCandidate["targets"] {
  const scale = spec.tierScale as { unit?: unknown; direction?: unknown; [key: string]: unknown } | null | undefined;
  if (!scale || spec.widget === "SCORECARD") return [];
  const unit = scale.unit === "%" ? "%" : scale.unit ? ` ${String(scale.unit)}` : "";
  return PLAN_TIERS.flatMap((tier) => {
    const at = scale[SCALE_KEYS[tier]];
    if (typeof at !== "number" || !Number.isFinite(at)) return [];
    return [{ tier, criterion: `${Math.round(at * 100) / 100}${unit} or ${scale.direction === "lower" ? "less" : "more"}` }];
  });
}

/** The levels a tracker describes: the written ones, else the ones it keeps as numbers. */
function levelsOf(spec: Spec | undefined): PlanCandidate["targets"] {
  if (!spec) return [];
  const written = (projectSpec(spec as Parameters<typeof projectSpec>[0])?.tiers ?? []).filter((t) => t.criterion?.trim());
  return written.length > 0 ? written.map((t) => ({ tier: t.key, criterion: t.criterion })) : scaleLevels(spec);
}

/** Every goal, with the levels its tracker describes and the ones above its current tier. */
function ladders(f: Pick<PlanFacts, "tree" | "health" | "specs">) {
  const tierOf = new Map(f.health.groups.flatMap((g) => g.goals).map((r) => [r.id, r.tier?.tier ?? null]));
  return allGoals(f.tree).map((goal) => {
    const levels = levelsOf(f.specs.get(goal.id));
    const current = (tierOf.get(goal.id) ?? null) as GoalTier | null;
    const rank = current ? TIER_ORDER.indexOf(current) : 0;
    return { goal, current, levels, above: levels.filter((t) => TIER_ORDER.indexOf(t.tier) > rank) };
  });
}

/** Goals with a tier above the current one to aim for. */
export function planCandidates(f: Pick<PlanFacts, "tree" | "health" | "specs">): PlanCandidate[] {
  return ladders(f).filter((l) => l.above.length > 0).map(({ goal, current, above }) => ({
    goalId: goal.id,
    title: goal.title,
    dueDate: goal.dueDate || null,
    current,
    targets: above,
  }));
}

/** The other goals, and why each has nothing to aim for. */
export function unplannableGoals(f: Pick<PlanFacts, "tree" | "health" | "specs">): UnplannableGoal[] {
  return ladders(f).filter((l) => l.above.length === 0).map(({ goal, levels }) => ({
    goalId: goal.id,
    title: goal.title,
    // Only "Not achieved" written down says nothing about how to do better.
    reason: levels.some((t) => t.tier !== "not_achieved") ? "top_tier" : "no_levels",
  }));
}

const clip = (s: string) => (s.length > PLAN_LIMITS.title ? `${s.slice(0, PLAN_LIMITS.title - 1)}…` : s);

/**
 * First actions towards a tier, from what the goal's own data says is
 * missing: open questions, missed periods, the distance to the target, the
 * tier's criterion and evidence for it. A start to edit, not advice.
 */
export function draftActions(input: {
  detail: GoalDetail;
  target: PlanCandidate["targets"][number];
  dueDate: string | null;
  /** Labels of missed plan periods, oldest first. */
  missed: readonly string[];
  hasQuestions: boolean;
  hasEvidence: boolean;
  now: Date;
}): Array<{ title: string; due: string }> {
  const { detail, target, missed, now } = input;
  const today = now.getTime();
  const yearEnd = Date.UTC(now.getUTCFullYear(), 11, 31);
  const due = input.dueDate ? Date.parse(input.dueDate) : NaN;
  // A cycle is a calendar year, so a goal with no date (or a past one) ends with it.
  const end = Math.max(Number.isFinite(due) && due > today ? due : yearEnd, today + DAY_MS);
  const soon = isoDay(Math.min(end, today + 7 * DAY_MS));
  /** Days before the end, but never before tomorrow. */
  const before = (days: number) => isoDay(Math.max(today + DAY_MS, end - days * DAY_MS));

  const out: Array<{ title: string; due: string }> = [];
  if (input.hasQuestions) out.push({ title: "Answer the tracker's setup questions", due: soon });
  if (missed.length > 0) {
    const shown = missed.slice(0, 3);
    out.push({ title: `Fill in ${listed(missed.length > 3 ? [...shown, `${missed.length - 3} more`] : shown)}`, due: soon });
  }
  const gap = gapToNextTier(detail);
  if ("numericGap" in gap && gap.numericGap && gap.numericGap.remaining > 0 && !gap.automatic) {
    const { remaining, unit, window } = gap.numericGap;
    out.push({ title: `Log ${remaining} more${unit ? ` ${unit}` : ""} for ${window}`, due: before(14) });
  }
  out.push({ title: clip(`Reach: ${target.criterion}`), due: before(14) });
  if (!input.hasEvidence) out.push({ title: "Star work that proves it", due: before(7) });
  return out;
}

/**
 * The goals of a saved plan. An action that was already there keeps its id
 * and, unless told otherwise, whether and when it was done.
 */
export function mergePlanGoals(input: readonly PlanGoalInput[], stored: StoredPlan | undefined, tree: GoalTreeView, now: Date): CompletionPlanGoal[] {
  const titles = goalTitles(tree);
  const ids = input.map((g) => g.goalId);
  const unknown = ids.filter((id) => !titles.has(id));
  if (unknown.length > 0) throw new HttpError(404, "not_found", `Not one of your goals: ${unknown.join(", ")}.`);
  if (new Set(ids).size !== ids.length) throw new HttpError(400, "validation_error", "Each goal can be in the plan once.");
  const before = new Map((stored?.goals ?? []).flatMap((g) => g.actions).map((a) => [a.id, a]));
  const used = new Set<string>();
  return input.map((g) => ({
    goalId: g.goalId,
    tier: g.tier,
    actions: g.actions.map((a) => {
      const old = a.id && !used.has(a.id) ? before.get(a.id) : undefined;
      if (old) used.add(old.id);
      const done = a.done ?? (old ? old.doneAt !== null : false);
      return { id: old?.id ?? randomUUID(), title: a.title, due: a.due ?? null, doneAt: done ? (old?.doneAt ?? now) : null };
    }),
  }));
}

/** Drafted goals take their place in the plan; every goal not drafted stays as it is. */
export function mergeDraft(
  current: readonly CompletionPlanGoal[],
  drafted: readonly CompletionPlanGoal[],
  leaveOut: readonly string[] = [],
): CompletionPlanGoal[] {
  const byId = new Map(drafted.map((g) => [g.goalId, g]));
  const out = new Set(leaveOut.filter((id) => !byId.has(id)));
  const had = new Set(current.map((g) => g.goalId));
  const goals = [
    ...current.filter((g) => !out.has(g.goalId)).map((g) => byId.get(g.goalId) ?? g),
    ...drafted.filter((g) => !had.has(g.goalId)),
  ];
  if (goals.length > PLAN_LIMITS.goals) throw new HttpError(400, "validation_error", `A plan holds at most ${PLAN_LIMITS.goals} goals.`);
  return goals;
}

const noSuchAction = (ids: readonly string[]) =>
  new HttpError(404, "not_found", `Not in the plan: ${ids.join(", ")}. Read the plan again with open_process (process: plan).`);

/** Add actions and change the wording or date of others. Everything else stays, done or not. */
export function editPlanActions(
  current: readonly CompletionPlanGoal[],
  changes: {
    add?: ReadonlyArray<{ goalId: string; tier?: GoalTier; title: string; due?: string | null }>;
    edit?: ReadonlyArray<{ actionId: string; title?: string; due?: string | null }>;
  },
  tree: GoalTreeView,
): CompletionPlanGoal[] {
  const edits = new Map((changes.edit ?? []).map((e) => [e.actionId, e]));
  const known = new Set(current.flatMap((g) => g.actions).map((a) => a.id));
  const missing = [...edits.keys()].filter((id) => !known.has(id));
  if (missing.length > 0) throw noSuchAction(missing);
  const goals = current.map((g) => ({
    ...g,
    actions: g.actions.map((a) => {
      const e = edits.get(a.id);
      return e ? { ...a, ...(e.title !== undefined ? { title: e.title } : {}), ...(e.due !== undefined ? { due: e.due } : {}) } : a;
    }),
  }));
  const titles = goalTitles(tree);
  for (const a of changes.add ?? []) {
    const title = titles.get(a.goalId);
    if (title === undefined) throw new HttpError(404, "not_found", `Not one of your goals: ${a.goalId}.`);
    let goal = goals.find((g) => g.goalId === a.goalId);
    if (!goal) {
      if (!a.tier) throw new HttpError(400, "validation_error", `"${title}" isn't in the plan yet. Say which tier it aims for.`);
      if (goals.length >= PLAN_LIMITS.goals) throw new HttpError(400, "validation_error", `A plan holds at most ${PLAN_LIMITS.goals} goals.`);
      goal = { goalId: a.goalId, tier: a.tier, actions: [] };
      goals.push(goal);
    }
    if (goal.actions.length >= PLAN_LIMITS.actionsPerGoal) {
      throw new HttpError(400, "validation_error", `"${title}" already has ${PLAN_LIMITS.actionsPerGoal} actions, the most a goal can have.`);
    }
    goal.actions.push({ id: randomUUID(), title: a.title, due: a.due ?? null, doneAt: null });
  }
  return goals;
}

/** Take actions, or whole goals, out. A goal whose last action goes leaves with it. */
export function removeFromPlan(
  current: readonly CompletionPlanGoal[],
  { actionIds = [], goalIds = [] }: { actionIds?: readonly string[]; goalIds?: readonly string[] },
): CompletionPlanGoal[] {
  const noAction = actionIds.filter((id) => !current.some((g) => g.actions.some((a) => a.id === id)));
  const noGoal = goalIds.filter((id) => !current.some((g) => g.goalId === id));
  if (noAction.length + noGoal.length > 0) throw noSuchAction([...noAction, ...noGoal]);
  return current
    .filter((g) => !goalIds.includes(g.goalId))
    .map((g) => ({ ...g, actions: g.actions.filter((a) => !actionIds.includes(a.id)) }))
    .filter((g) => g.actions.length > 0);
}
