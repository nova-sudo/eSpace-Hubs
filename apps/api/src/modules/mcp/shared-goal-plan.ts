/**
 * A shared goal's plan from a few picks (how often, how many times, what to
 * fill in), so a manager can assign one without writing a description for
 * the composer. The result goes through `checkAssignableSpec`, the
 * website's own rules, like any other plan.
 */

import { HttpError } from "../../middleware/error-handler.js";

export const PLAN_CADENCES = ["weekly", "biweekly", "monthly", "quarterly"] as const;
export type PlanCadence = (typeof PLAN_CADENCES)[number];

export const PLAN_FIELD_KINDS = ["checkbox", "counter", "scale", "number", "text", "date", "select", "link"] as const;

export interface QuickPlanField {
  label: string;
  kind: (typeof PLAN_FIELD_KINDS)[number];
  unit?: string;
  options?: string[];
  optional?: boolean;
}

export interface QuickPlan {
  cadence: PlanCadence;
  periods: number;
  start_date?: string;
  prompt?: string;
  fields: QuickPlanField[];
}

/** The raw COMPOSED spec for a quick plan (not yet validated). */
export function quickPlanSpec(title: string, plan: QuickPlan): Record<string, unknown> {
  for (const f of plan.fields) {
    if (f.kind === "select" && (f.options ?? []).length < 2) {
      throw new HttpError(400, "validation_error", `"${f.label}" needs at least two options to pick from.`);
    }
  }
  return {
    title,
    kind: "manual",
    widget: "COMPOSED",
    reasoning: "",
    fields: plan.fields.map((f, i) => ({
      id: `f${i + 1}`,
      kind: f.kind,
      label: f.label,
      ...(f.unit ? { unit: f.unit } : {}),
      ...(f.kind === "select" ? { options: f.options } : {}),
      ...(f.optional ? { optional: true } : {}),
    })),
    composed: {
      cadence: plan.cadence,
      periodCount: plan.periods,
      ...(plan.start_date ? { cycleStart: plan.start_date } : {}),
      ...(plan.prompt ? { prompt: plan.prompt } : {}),
    },
  };
}
