import { z } from "zod";
import { PLAN_LIMITS, PLAN_TIERS } from "./plan.js";

const goalId = z.string().min(1).max(200);
const tier = z.enum(PLAN_TIERS);
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.").refine((s) => {
  const d = new Date(`${s}T00:00:00Z`);
  // JavaScript rolls 31 February over to March, so compare it back.
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}, "That day doesn't exist.");

export const draftPlanSchema = z.object({
  targets: z.array(z.object({ goalId, tier })).min(1).max(PLAN_LIMITS.goals),
});

export const savePlanSchema = z.object({
  /** The version the edits started from; null when there was no plan. */
  baseVersion: z.string().max(64).nullable(),
  goals: z.array(z.object({
    goalId,
    tier,
    actions: z.array(z.object({
      id: z.string().min(1).max(64).optional(),
      title: z.string().trim().min(1).max(PLAN_LIMITS.title),
      due: day.nullable().optional(),
      done: z.boolean().optional(),
    })).min(1).max(PLAN_LIMITS.actionsPerGoal),
  })).min(1).max(PLAN_LIMITS.goals),
});

export const tickActionSchema = z.object({ done: z.boolean() });
