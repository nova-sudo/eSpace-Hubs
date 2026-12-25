/**
 * `arrange_page`: the agent asks for the page to be rearranged around the
 * person's own goals. It names things by id and shows nothing itself: the
 * website draws them from its own data. Everything named is checked here
 * first, so a wrong id or date goes back to the agent and the page stays
 * still. Pure; agent.test.ts.
 */

import { z } from "zod";
import { allGoals, livePlan } from "../completion-plan/plan.js";
import { day } from "../completion-plan/schemas.js";
import type { GoalTreeView, GuidedView, SnapshotView } from "../mcp/data.js";

const id = z.string().min(1).max(200);

const piece = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("plan_action"),
    action_id: id.describe("An action of the user's completion plan, from open_process (process plan)."),
    move_to: day.optional().describe("Suggest this date instead (YYYY-MM-DD). The user keeps or undoes it; at most one piece may have it."),
  }),
  z.object({
    kind: z.literal("weekly_trend"),
    goal_id: id,
    mark_week: z.string().regex(/^W\d{2}-\d{4}$/, "Use W45-2026.").optional().describe("Point at this saved week, for example W45-2026."),
  }),
]);

export const arrangeSchema = z.object({
  focus: z.array(id).max(2).default([]).describe("Goals to bring forward, by id."),
  actions: z
    .array(id)
    .max(8)
    .default([])
    .describe("Actions of the completion plan the answer is about, by id: the Plan page keeps these in view and folds the rest."),
  pieces: z.array(piece).max(3).default([]),
  keep_cards: z.boolean().default(false).describe("Keep the cards earlier answers put on the page."),
});

export type Arrangement = z.infer<typeof arrangeSchema>;

/** What the person has, as far as an arrangement can name it. */
export interface ArrangeFacts {
  goalIds: ReadonlySet<string>;
  plan: { status: "draft" | "active"; actions: ReadonlyMap<string, { done: boolean; due: string | null }> } | null;
  /** Goal id → the saved weeks that hold a number for it. */
  weeks: ReadonlyMap<string, ReadonlySet<string>>;
}

export function arrangeFacts(tree: GoalTreeView, guided: GuidedView, snapshots: readonly SnapshotView[]): ArrangeFacts {
  const plan = livePlan(guided, tree);
  const weeks = new Map<string, Set<string>>();
  for (const s of snapshots) {
    for (const [goalId, reading] of Object.entries(s.goalReadings ?? {})) {
      const value = (reading as { cumulative?: unknown } | null)?.cumulative;
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      weeks.set(goalId, (weeks.get(goalId) ?? new Set()).add(s.week));
    }
  }
  return {
    goalIds: new Set(allGoals(tree).map((g) => g.id)),
    plan: plan && {
      status: plan.status,
      actions: new Map(plan.goals.flatMap((g) => g.actions.map((a) => [a.id, { done: a.doneAt !== null, due: a.due }] as const))),
    },
    weeks,
  };
}

function actionProblem(actionId: string, { plan }: ArrangeFacts): string | null {
  if (!plan) return "The user has no saved completion plan. Say so and offer to open the Plan page.";
  if (plan.status === "draft") return "Their completion plan is still a draft. Say so and offer to open the Plan page to save it.";
  const action = plan.actions.get(actionId);
  if (!action) return `There is no action with the id "${actionId}" in their plan. Read the plan with open_process.`;
  return action.done ? "That action is already done." : null;
}

/** What is wrong with it, in words the agent can act on, or null. `openGoal` is the goal whose own page is open. */
export function checkArrangement(a: Arrangement, facts: ArrangeFacts, today: string, openGoal?: string): string | null {
  // Asking only to keep what is there is a whole arrangement.
  if (a.focus.length + a.actions.length + a.pieces.length === 0) return a.keep_cards ? null : "Name at least one goal in focus, one action, or one entry in pieces.";
  const goals = [...a.focus, ...a.pieces.flatMap((p) => (p.kind === "weekly_trend" ? [p.goal_id] : []))];
  const unknown = goals.find((g) => !facts.goalIds.has(g));
  if (unknown) return `The user has no goal with the id "${unknown}". Look it up with list_goals.`;
  if (openGoal && a.focus.includes(openGoal)) {
    return "The user is already on that goal's own page, so it can't be brought forward there. Leave it out of focus: name pieces, or just answer.";
  }
  if (a.pieces.filter((p) => p.kind === "plan_action" && p.move_to).length > 1) return "Only one action can have move_to at a time.";

  for (const actionId of a.actions) {
    const wrong = actionProblem(actionId, facts);
    if (wrong) return wrong;
  }
  for (const p of a.pieces) {
    if (p.kind === "weekly_trend") {
      const saved = facts.weeks.get(p.goal_id)?.size ?? 0;
      if (saved < 2) {
        return `The snapshots hold ${saved === 0 ? "no week" : "only 1 week"} for that goal, and a trend needs two. Use show_chart to draw what the user logged, or say there is no trend yet.`;
      }
      if (p.mark_week && !facts.weeks.get(p.goal_id)?.has(p.mark_week)) {
        return `No reading is saved for that goal in week ${p.mark_week}. Leave mark_week out, or pick a saved week.`;
      }
      continue;
    }
    const wrong = actionProblem(p.action_id, facts);
    if (wrong) return wrong;
    const due = facts.plan?.actions.get(p.action_id)?.due;
    if (p.move_to && p.move_to < today) return `move_to can't be before today (${today}).`;
    if (p.move_to && p.move_to === due) return `That action is already due on ${due}. Suggest another date, or leave move_to out.`;
  }
  return null;
}

/** What an accepted arrangement put on the page, so the agent claims no more than that. */
export function whatIsShown({ focus, actions, pieces }: Arrangement): string {
  const count = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
  return [
    ...count(focus.length, "goal").map((g) => `${g} in focus`),
    ...count(actions.length, "plan action"),
    ...(focus.length + actions.length + pieces.length === 0 ? ["what was already there"] : []),
    ...pieces.map((p) => (p.kind === "weekly_trend" ? "a weekly trend of saved snapshots" : p.move_to ? `an action with ${p.move_to} suggested, not saved` : "a plan action")),
  ].join(", ");
}

/** The person's own day, as YYYY-MM-DD. */
export function dayIn(now: Date, timeZone?: string): string {
  try {
    // en-CA writes dates as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}
