/**
 * What an assistant needs to log a reading for a goal, derived from the
 * goal's tracker spec, and the check that a reading has the right shape.
 * Pure — unit-tested in mcp-writes.test.ts.
 *
 * Only trackers with a simple value are loggable over MCP for now, stored
 * exactly as their web widgets store them: COUNTER takes the amount to add
 * (the widget sums entries), SCALE a whole number 1–5, FREE_TEXT text,
 * BEFORE_AFTER `{ baseline, current }`. The rest (milestones, scorecards,
 * composed plans, …) have widget-specific shapes and are logged on the
 * Goals page.
 */

import { SPEC_KIND_META } from "@espace-devhub/shared/goal-specs";
import { HttpError } from "../../middleware/error-handler.js";

export type ValueShape = "amount" | "scale" | "text" | "before_after";

const SHAPES: Record<string, ValueShape> = {
  COUNTER: "amount",
  SCALE: "scale",
  FREE_TEXT: "text",
  BEFORE_AFTER: "before_after",
};

export interface LoggingGuide {
  tracker: string | null;
  /** auto = filled from Jira/GitLab/GitHub, nothing to log by hand. */
  variant: "auto" | "manual" | "hybrid" | null;
  loggable: boolean;
  valueShape: ValueShape | null;
  prompt: string | null;
  unit: string | null;
  cadence: string | null;
  contextQuestions: Array<{ id: string; prompt: string; kind: string; options?: string[] }>;
  note: string;
}

type Spec = Record<string, unknown> | null;

export function loggingGuide(spec: Spec): LoggingGuide {
  const widget = typeof spec?.widget === "string" ? spec.widget : null;
  const meta = widget
    ? (SPEC_KIND_META as Record<string, { variant?: string }>)[widget]
    : undefined;
  const variant = widget ? ((meta?.variant as LoggingGuide["variant"]) ?? "manual") : null;
  const manual = (spec?.manual ?? null) as { prompt?: unknown; unit?: unknown; cadence?: unknown } | null;
  const ctx = (spec?.context ?? null) as { questions?: unknown } | null;
  const questions = Array.isArray(ctx?.questions) ? ctx!.questions : [];
  const valueShape = widget ? (SHAPES[widget] ?? null) : null;
  const loggable = variant !== "auto" && valueShape !== null && spec?.untrackable == null;

  let note: string;
  if (!widget) note = "This goal has no tracker yet. Set one up on the Goals page.";
  else if (variant === "auto") note = "Tracked automatically from your connected tools. Nothing to log.";
  else if (!valueShape) note = `${widget} trackers are logged on the Goals page.`;
  else if (valueShape === "amount") note = "Log the amount to add (a number) with record_reading; entries are summed.";
  else if (valueShape === "scale") note = "Log a whole number from 1 to 5 with record_reading.";
  else if (valueShape === "text") note = "Log a short text entry with record_reading.";
  else note = "Log { baseline, current } numbers with record_reading.";

  return {
    tracker: widget,
    variant,
    loggable,
    valueShape,
    prompt: typeof manual?.prompt === "string" ? manual.prompt : null,
    unit: typeof manual?.unit === "string" ? manual.unit : null,
    cadence: typeof manual?.cadence === "string" ? manual.cadence : null,
    contextQuestions: questions
      .map((q) => q as { id?: unknown; prompt?: unknown; kind?: unknown; options?: unknown })
      .filter((q) => typeof q.id === "string")
      .map((q) => ({
        id: q.id as string,
        prompt: typeof q.prompt === "string" ? q.prompt : "",
        kind: typeof q.kind === "string" ? q.kind : "text",
        ...(Array.isArray(q.options) ? { options: q.options.filter((o): o is string => typeof o === "string") } : {}),
      })),
    note,
  };
}

/** Throw a 400 unless `value` fits the goal's tracker. Returns the value to store. */
export function checkReading(guide: LoggingGuide, value: unknown): number | string | { baseline: number; current: number } {
  if (!guide.loggable || !guide.valueShape) {
    throw new HttpError(400, "not_loggable", guide.note);
  }
  switch (guide.valueShape) {
    case "amount":
      if (typeof value === "number" && Number.isFinite(value) && value !== 0) return value;
      throw new HttpError(400, "validation_error", "This goal takes the amount to add, a non-zero number.");
    case "scale":
      if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5) return value;
      throw new HttpError(400, "validation_error", "This goal takes a whole number from 1 to 5.");
    case "text":
      if (typeof value === "string" && value.trim() && value.length <= 8_000) return value.trim();
      throw new HttpError(400, "validation_error", "This goal takes a short text entry.");
    case "before_after": {
      const v = value as { baseline?: unknown; current?: unknown } | null;
      if (
        v && typeof v === "object" &&
        typeof v.baseline === "number" && Number.isFinite(v.baseline) &&
        typeof v.current === "number" && Number.isFinite(v.current)
      ) {
        return { baseline: v.baseline, current: v.current };
      }
      throw new HttpError(400, "validation_error", "This goal takes { baseline, current } numbers.");
    }
  }
}
