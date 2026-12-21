/**
 * Pure edits to a goal tree for the MCP write tools. They take the stored
 * own-tree (never the synthetic shared goals) and return a new tree; the
 * caller writes it back with the same optimistic-concurrency guard the
 * Goals page uses. No IO — unit-tested in mcp-writes.test.ts.
 */

import { randomBytes } from "node:crypto";
import { isAssignedGoalId } from "@espace-devhub/shared/goal-specs";
import type { GoalL1, GoalL2, GoalPriority } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";

/** Same shape as the web store's ids (`g-<random>-<time>`). */
export function newGoalId(now: Date = new Date()): string {
  return `g-${randomBytes(5).toString("hex").slice(0, 7)}-${now.getTime().toString(36)}`;
}

export interface GoalFields {
  title?: string;
  description?: string;
  rubric?: string;
  code?: string;
  category?: string;
  weightage?: number;
  priority?: GoalPriority;
  startDate?: string;
  dueDate?: string;
}

const MAX_L1 = 200;
const MAX_L2 = 200;

function refuseShared(id: string): void {
  if (isAssignedGoalId(id)) {
    throw new HttpError(
      403,
      "assigned_goal_readonly",
      "Shared goals are set by your manager and can't be edited here.",
    );
  }
}

/**
 * Add an objective (no `parentId`) or a goal under objective `parentId`.
 * Returns the new tree and the created item's id.
 */
export function addGoal(
  l1s: GoalL1[],
  input: GoalFields & { title: string; parentId?: string | null },
  id: string,
): { l1s: GoalL1[]; id: string; level: "objective" | "goal" } {
  if (!input.parentId) {
    if (l1s.length >= MAX_L1) throw new HttpError(409, "too_many_goals", "Too many objectives.");
    const l1: GoalL1 = {
      id,
      code: input.code ?? "",
      title: input.title,
      description: input.description ?? "",
      rubric: input.rubric ?? "",
      weightage: input.weightage ?? 0,
      category: input.category ?? "",
      l2s: [],
    };
    return { l1s: [...l1s, l1], id, level: "objective" };
  }
  refuseShared(input.parentId);
  const idx = l1s.findIndex((l1) => l1.id === input.parentId);
  if (idx < 0) {
    throw new HttpError(404, "not_found", "No objective with that id. Use list_goals to find it.");
  }
  const parent = l1s[idx]!;
  if (parent.l2s.length >= MAX_L2) throw new HttpError(409, "too_many_goals", "Too many goals under that objective.");
  const l2: GoalL2 = {
    id,
    code: input.code ?? "",
    title: input.title,
    description: input.description ?? "",
    rubric: input.rubric ?? "",
    weightage: input.weightage ?? 0,
    priority: input.priority ?? "",
    startDate: input.startDate ?? "",
    dueDate: input.dueDate ?? "",
    category: input.category ?? parent.category,
  };
  const next = l1s.slice();
  next[idx] = { ...parent, l2s: [...parent.l2s, l2] };
  return { l1s: next, id, level: "goal" };
}

/** Change fields on an objective or a goal. Unknown keys are ignored. */
export function updateGoal(
  l1s: GoalL1[],
  goalId: string,
  patch: GoalFields,
): { l1s: GoalL1[]; level: "objective" | "goal"; before: Record<string, unknown> } {
  refuseShared(goalId);
  const pick = <T extends object>(obj: T, keys: string[]) =>
    Object.fromEntries(keys.map((k) => [k, (obj as Record<string, unknown>)[k]]));
  const keys = Object.keys(patch).filter(
    (k) => (patch as Record<string, unknown>)[k] !== undefined,
  );
  if (keys.length === 0) throw new HttpError(400, "validation_error", "Nothing to change.");

  const l1Idx = l1s.findIndex((l1) => l1.id === goalId);
  if (l1Idx >= 0) {
    const l1 = l1s[l1Idx]!;
    const allowed = ["title", "description", "rubric", "code", "category", "weightage"];
    const bad = keys.filter((k) => !allowed.includes(k));
    if (bad.length) {
      throw new HttpError(400, "validation_error", `Objectives have no ${bad.join(", ")}.`);
    }
    const next = l1s.slice();
    next[l1Idx] = { ...l1, ...pick(patch, keys) } as GoalL1;
    return { l1s: next, level: "objective", before: pick(l1, keys) };
  }
  for (let i = 0; i < l1s.length; i++) {
    const l1 = l1s[i]!;
    const j = l1.l2s.findIndex((l2) => l2.id === goalId);
    if (j < 0) continue;
    const l2 = l1.l2s[j]!;
    const l2s = l1.l2s.slice();
    l2s[j] = { ...l2, ...pick(patch, keys) } as GoalL2;
    const next = l1s.slice();
    next[i] = { ...l1, l2s };
    return { l1s: next, level: "goal", before: pick(l2, keys) };
  }
  throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
}

/** Find a goal (L2) in own + shared trees. */
export function findGoal(l1s: GoalL1[], goalId: string): GoalL2 | null {
  for (const l1 of l1s) {
    const g = l1.l2s?.find((l2) => l2.id === goalId);
    if (g) return g;
  }
  return null;
}

/** Context answer keys must be questions the goal's spec asks, when it lists them. */
export function checkContextKeys(spec: Record<string, unknown> | null, keys: string[]): void {
  const ctx = spec?.context as { questions?: Array<{ id?: unknown }> } | undefined;
  const ids = (ctx?.questions ?? []).map((q) => q?.id).filter((x): x is string => typeof x === "string");
  if (ids.length === 0) {
    throw new HttpError(400, "no_context_questions", "This goal has no context questions to answer.");
  }
  const unknown = keys.filter((k) => !ids.includes(k));
  if (unknown.length) {
    throw new HttpError(
      400,
      "validation_error",
      `Unknown question id: ${unknown.join(", ")}. Valid ids: ${ids.join(", ")}.`,
    );
  }
}

/** Evidence ids follow the web's convention: kind prefix + the display ref. */
export function evidenceId(kind: "merged-pr" | "ticket" | "review", ref: string): string {
  const clean = ref.trim().replace(/^[!#]/, "");
  const prefix = kind === "merged-pr" ? "mr" : kind;
  return `${prefix}-${clean}`.slice(0, 256);
}

/** Remove an objective (with its goals) or one goal. */
export function removeGoal(
  l1s: GoalL1[],
  id: string,
): { l1s: GoalL1[]; level: "objective" | "goal"; removed: { title: string; goals: number } } {
  refuseShared(id);
  const l1 = l1s.find((x) => x.id === id);
  if (l1) {
    return {
      l1s: l1s.filter((x) => x !== l1),
      level: "objective",
      removed: { title: l1.title, goals: l1.l2s.length },
    };
  }
  for (const parent of l1s) {
    const l2 = parent.l2s.find((x) => x.id === id);
    if (l2) {
      return {
        l1s: l1s.map((x) => (x === parent ? { ...x, l2s: x.l2s.filter((g) => g !== l2) } : x)),
        level: "goal",
        removed: { title: l2.title, goals: 1 },
      };
    }
  }
  throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
}

export interface ImportObjective extends GoalFields {
  title: string;
  goals?: Array<GoalFields & { title: string }>;
}

/** A fresh tree from an import, with new ids. */
export function buildImportTree(objectives: ImportObjective[], newId: () => string): GoalL1[] {
  let l1s: GoalL1[] = [];
  for (const o of objectives) {
    const { goals, ...fields } = o;
    const added = addGoal(l1s, fields, newId());
    l1s = added.l1s;
    for (const g of goals ?? []) {
      l1s = addGoal(l1s, { ...g, parentId: added.id, category: g.category ?? o.category }, newId()).l1s;
    }
  }
  return l1s;
}
