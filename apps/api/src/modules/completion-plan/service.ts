/**
 * The Goal Completion Plan for the website: read, draft, save and tick.
 * One plan per person, shared with the chat, by the rules in plan.ts.
 *
 * The page can be open in an old tab while the chat changes the plan, so a
 * save says which version it was based on and is refused when that is no
 * longer the stored one.
 */

import { randomUUID } from "node:crypto";
import type { CompletionPlanGoal, GoalTier } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { DataOwner, McpData } from "../mcp/data.js";
import { planGrid } from "../mcp/entries.js";
import { needsContext, owedPeriods } from "../mcp/forms.js";
import type { PlanCandidate, PlanGoal } from "../mcp/process-model.js";
import {
  allGoals, draftActions, goalTitles, livePlan, mergePlanGoals, planCandidates, planGoalsView, planVersion, unplannableGoals,
  type PlanFacts, type PlanGoalInput, type StoredPlan, type UnplannableGoal,
} from "./plan.js";

export type PlanReads = Pick<
  McpData,
  "goalTree" | "goalHealth" | "goalDetail" | "goalSpec" | "goalInputs" | "goalContextAnswers" | "listEvidence" | "guided"
>;

export interface PlanStore {
  /** Store the plan if the stored one is still `expected`; false when it isn't. */
  replace(who: DataOwner, plan: StoredPlan, expected: StoredPlan | undefined): Promise<boolean>;
  /** Set or clear when an action was done; the plan after it, or null when the action isn't there. */
  tick(who: DataOwner, actionId: string, doneAt: Date | null): Promise<StoredPlan | null>;
}

export interface PlanPage {
  status: "none" | "draft" | "active";
  version: string | null;
  goals: PlanGoal[];
  candidates: PlanCandidate[];
  unplannable: UnplannableGoal[];
}

export interface PlanTarget {
  goalId: string;
  tier: GoalTier;
}

const ENTRY_LIMIT = 500;
const EVIDENCE_LIMIT = 200;

export async function loadPlanFacts(data: PlanReads, who: DataOwner, now: Date): Promise<PlanFacts> {
  const [tree, health, evidence, guided] = await Promise.all([
    data.goalTree(who),
    data.goalHealth(who),
    data.listEvidence(who, EVIDENCE_LIMIT),
    data.guided?.(who) ?? {},
  ]);
  const loaded = await Promise.all(allGoals(tree).map(async (g) => {
    const spec = await data.goalSpec(who, g.id);
    const asks = (spec?.context as { required?: unknown } | undefined)?.required === true;
    return { id: g.id, spec, open: asks && needsContext(spec, await data.goalContextAnswers(who, g.id)) };
  }));
  return {
    now,
    tree,
    health,
    specs: new Map(loaded.flatMap((x) => (x.spec ? [[x.id, x.spec] as const] : []))),
    questions: loaded.filter((x) => x.open).map((x) => x.id),
    evidence,
    guided,
  };
}

/** Actions for each target. A goal already planned for the same tier keeps the ones it has. */
export async function draftPlanGoals(
  data: PlanReads,
  who: DataOwner,
  f: PlanFacts,
  targets: readonly PlanTarget[],
  hint = "Choose one of the tiers above its current one.",
): Promise<CompletionPlanGoal[]> {
  const candidates = new Map(planCandidates(f).map((c) => [c.goalId, c]));
  const current = new Map((livePlan(f.guided, f.tree)?.goals ?? []).map((g) => [g.goalId, g]));
  const proven = new Set(f.evidence.flatMap((e) => e.goalIds ?? []));
  const wanted = new Map(targets.map((t) => [t.goalId, t.tier]));
  return Promise.all([...wanted].map(async ([id, to]): Promise<CompletionPlanGoal> => {
    const kept = current.get(id);
    if (kept?.tier === to) return kept;
    const c = candidates.get(id);
    const target = c?.targets.find((t) => t.tier === to);
    if (!c || !target) {
      throw new HttpError(400, "validation_error", `"${goalTitles(f.tree).get(id) ?? id}" can't aim for that tier. ${hint}`);
    }
    const spec = f.specs.get(id) ?? null;
    const [detail, entries] = await Promise.all([
      data.goalDetail(who, id),
      spec?.widget === "COMPOSED" ? data.goalInputs(who, id, ENTRY_LIMIT) : [],
    ]);
    const owed = new Set(owedPeriods(spec, entries, f.now.getTime()));
    const missed = owed.size > 0
      ? planGrid(spec!, entries, f.now.getTime()).windows.filter((w) => owed.has(w.number)).map((w) => w.label)
      : [];
    const actions = draftActions({
      detail, target, missed, dueDate: c.dueDate, now: f.now,
      hasQuestions: f.questions.includes(id),
      hasEvidence: proven.has(id),
    });
    return { goalId: id, tier: to, actions: actions.map((a) => ({ id: randomUUID(), title: a.title, due: a.due, doneAt: null })) };
  }));
}

const changed = () =>
  new HttpError(409, "plan_changed", "Your plan was changed somewhere else since you opened it. Load the latest version, then save again.");

export function createPlanService({ data, store, now = () => new Date() }: { data: PlanReads; store: PlanStore; now?: () => Date }) {
  return {
    async read(who: DataOwner): Promise<PlanPage> {
      const f = await loadPlanFacts(data, who, now());
      const plan = livePlan(f.guided, f.tree);
      return {
        status: plan?.status ?? "none",
        version: planVersion(f.guided.plan),
        goals: planGoalsView(plan?.goals ?? [], f.tree),
        candidates: planCandidates(f),
        unplannable: unplannableGoals(f),
      };
    },

    /** Suggested actions to edit. Nothing is stored until save. */
    async draft(who: DataOwner, targets: readonly PlanTarget[]): Promise<{ goals: PlanGoal[] }> {
      const f = await loadPlanFacts(data, who, now());
      return { goals: planGoalsView(await draftPlanGoals(data, who, f, targets), f.tree) };
    },

    async save(who: DataOwner, goals: readonly PlanGoalInput[], baseVersion: string | null) {
      const [tree, guided] = await Promise.all([data.goalTree(who), data.guided?.(who)]);
      const stored = guided?.plan;
      if (planVersion(stored) !== baseVersion) throw changed();
      const plan: StoredPlan = { status: "active", goals: mergePlanGoals(goals, stored, tree, now()) };
      if (!(await store.replace(who, plan, stored))) throw changed();
      return { status: plan.status, version: planVersion(plan), goals: planGoalsView(plan.goals, tree) };
    },

    async tick(who: DataOwner, actionId: string, done: boolean) {
      const plan = await store.tick(who, actionId, done ? now() : null);
      if (!plan) throw new HttpError(404, "not_found", "That action isn't in the plan any more. Load the latest version.");
      return { actionId, done, version: planVersion(plan) };
    },
  };
}

export type PlanService = ReturnType<typeof createPlanService>;
