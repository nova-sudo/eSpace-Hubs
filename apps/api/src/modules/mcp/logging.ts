/**
 * What an assistant needs to log a reading for a goal, derived from the
 * goal's tracker spec, and the check that a reading has the right shape.
 * Pure — unit-tested in mcp-writes.test.ts.
 *
 * Values are stored exactly as their web widgets store them: COUNTER takes
 * the amount to add (the widget sums entries), SCALE a whole number 1–5,
 * FREE_TEXT text, BEFORE_AFTER `{ baseline, current }`, DATE_LOG the day as
 * an ISO timestamp, INCIDENT_LOG `{ severity, downtime?, rca?, … }` or
 * `{ deliverables }`. Checklists go through update_checklist and plans
 * (COMPOSED) through fill_period (entries.ts).
 */

import {
  canDisputeDefects, canExplain, claimParts, goalNeeds, handLoggedParts, SPEC_KIND_META, type ClaimPart,
} from "@espace-devhub/shared/goal-specs";
import { HttpError } from "../../middleware/error-handler.js";
import { partSpec } from "./parts.js";

export type ValueShape = "amount" | "scale" | "text" | "before_after" | "date" | "incident";

const SHAPES: Record<string, ValueShape> = {
  COUNTER: "amount",
  SCALE: "scale",
  FREE_TEXT: "text",
  BEFORE_AFTER: "before_after",
  DATE_LOG: "date",
  INCIDENT_LOG: "incident",
};

/** Trackers logged through their own tool rather than record_reading. */
const OTHER_TOOL: Record<string, string> = {
  MILESTONE: "update_checklist",
  RECURRING_MILESTONE: "update_checklist",
  COMPOSED: "get_period, then fill_period",
};

export const SEVERITIES = ["P1", "P2", "P3", "P4"] as const;

export interface LoggingGuide {
  tracker: string | null;
  /** auto = filled from Jira/GitLab/GitHub, nothing to log by hand. */
  variant: "auto" | "manual" | "hybrid" | null;
  loggable: boolean;
  /** The tool that logs this tracker. */
  logWith: string | null;
  valueShape: ValueShape | null;
  prompt: string | null;
  unit: string | null;
  cadence: string | null;
  contextQuestions: Array<{ id: string; prompt: string; kind: string; options?: string[] }>;
  /** How to log it, for the assistant: names tools and argument shapes. Never shown to a person. */
  note: string;
  /** Why there is nothing to log by hand, in words for the person; null when there is. */
  reason: string | null;
  /** What is missing from the setup, most important first, and the tool that fixes it. */
  needs: Array<{ text: string; blocking: boolean; fixWith: "update_tracker_settings" | "answer_goal_context" }>;
  /** A scorecard's parts that are logged by hand: pass `part` to the tool. */
  parts: Array<Pick<LoggingGuide, "tracker" | "logWith" | "valueShape" | "prompt" | "unit" | "cadence" | "note"> & { part: number; label: string }>;
  /** What the user can say with add_claim for their manager to confirm, because no tool shows it. */
  claims: { parts: ClaimPart[]; explanation: boolean; defects: boolean };
}

type Spec = Record<string, unknown> | null;

const sentence = (texts: string[]) => texts.map((t) => (/[.?!]$/.test(t) ? t : `${t}.`)).join(" ");

/** `answers`: the goal's saved context answers; without them an unanswered question isn't named as missing. */
export function loggingGuide(spec: Spec, { answers }: { answers?: Record<string, unknown> } = {}): LoggingGuide {
  const widget = typeof spec?.widget === "string" ? spec.widget : null;
  const meta = widget
    ? (SPEC_KIND_META as Record<string, { variant?: string }>)[widget]
    : undefined;
  const variant = widget ? ((meta?.variant as LoggingGuide["variant"]) ?? "manual") : null;
  const manual = (spec?.manual ?? null) as { prompt?: unknown; unit?: unknown; cadence?: unknown } | null;
  const ctx = (spec?.context ?? null) as { questions?: unknown } | null;
  const questions = Array.isArray(ctx?.questions) ? ctx!.questions : [];
  const valueShape = widget ? (SHAPES[widget] ?? null) : null;
  const other = widget ? (OTHER_TOOL[widget] ?? null) : null;
  const untrackable = spec?.untrackable != null;
  const delegated = (spec?.delegated as { delegated?: unknown } | null | undefined)?.delegated === true;
  const loggable = variant !== "auto" && valueShape !== null && !untrackable;
  const missing = goalNeeds(spec, answers ? { answers } : {});
  const parts = untrackable ? [] : handLoggedParts(spec, "").map((p) => {
    const g = loggingGuide(partSpec(p));
    return {
      part: p.index + 1, label: p.label, tracker: g.tracker, logWith: g.logWith,
      valueShape: g.valueShape, prompt: g.prompt, unit: g.unit, cadence: g.cadence, note: g.note,
    };
  });
  const byPart = [...new Set(parts.map((p) => p.logWith).filter((t): t is string => t !== null))];
  const logWith =
    byPart.length ? `${byPart.join(" or ")}, with part`
    : variant === "auto" || untrackable || !widget ? null
    : loggable ? "record_reading" : other;

  let reason: string | null = null;
  if (!widget) reason = "This goal has no tracker yet. Set one up on the goal's page.";
  else if (parts.length) reason = null;
  else if (variant === "auto") {
    reason = missing.length
      ? `Tracked automatically from your connected tools, but its setup isn't finished. ${sentence(missing.map((n) => n.text))}`
      : "Tracked automatically from your connected tools. Nothing to log.";
  }
  else if (untrackable) reason = "This goal can't be tracked with numbers or entries, so there is nothing to log.";
  else if (!other && !valueShape) reason = "Fill this one in on the goal's page.";

  let note: string;
  if (reason) note = missing.length && variant === "auto" ? `${reason} Ask the user for it, then save it with the tool in needs.` : reason;
  else if (parts.length) {
    note = `Part of this goal is logged by hand: ${parts.map((p) => `part ${p.part}, ${p.label}: ${p.note}`).join(" ")} Pass part with each call. The rest is measured from connected tools.`;
  }
  else if (other) {
    note =
      widget === "COMPOSED"
        ? "A plan: call get_period to see what this period asks for, then fill_period to save values and evidence."
        : "A checklist: call update_checklist to tick, untick, add or remove items.";
  } else if (valueShape === "amount") note = "Log the amount to add (a number) with record_reading; entries are summed.";
  else if (valueShape === "scale") note = "Log a whole number from 1 to 5 with record_reading.";
  else if (valueShape === "text") note = "Log a short text entry with record_reading.";
  else if (valueShape === "date") note = "Log the day it happened (YYYY-MM-DD) with record_reading; each entry is one occurrence.";
  else if (valueShape === "incident") {
    note =
      'Log an incident with record_reading as { severity: "P1"-"P4", downtime?: minutes, rca?, action?, preventive?: "open"|"closed", resolvedAt?, writeUpAt? }, or the period\'s delivered count as { deliverables: n }.';
  } else note = "Log { baseline, current } numbers with record_reading.";

  return {
    tracker: widget,
    variant,
    loggable,
    logWith,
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
    reason,
    needs: missing.map((n) => ({
      text: n.text, blocking: n.blocking, fixWith: n.fix === "settings" ? ("update_tracker_settings" as const) : ("answer_goal_context" as const),
    })),
    parts,
    claims: { parts: delegated || untrackable ? [] : claimParts(spec), explanation: canExplain(spec), defects: canDisputeDefects(spec) && !delegated },
  };
}

/** A plain number, also when it was sent as text ("3", "2.5"); null for anything else. */
export function toNumber(value: unknown): number | null {
  const n = typeof value === "string" && /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(value.trim()) ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** An object, also when it was sent as its JSON text. */
function toObject(value: unknown): Record<string, unknown> | null {
  let v = value;
  if (typeof v === "string" && v.trim().startsWith("{")) {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Throw a 400 unless `value` fits the goal's tracker. Returns the value to store. */
export function checkReading(
  guide: LoggingGuide,
  value: unknown,
): number | string | { baseline: number; current: number } | Record<string, unknown> {
  if (!guide.loggable || !guide.valueShape) {
    throw new HttpError(400, "not_loggable", guide.note);
  }
  switch (guide.valueShape) {
    case "amount": {
      const n = toNumber(value);
      if (n !== null && n !== 0) return n;
      throw new HttpError(400, "validation_error", "This goal takes the amount to add, a non-zero number.");
    }
    case "scale": {
      const n = toNumber(value);
      if (n !== null && Number.isInteger(n) && n >= 1 && n <= 5) return n;
      throw new HttpError(400, "validation_error", "This goal takes a whole number from 1 to 5.");
    }
    case "text":
      if (typeof value === "string" && value.trim() && value.length <= 8_000) return value.trim();
      throw new HttpError(400, "validation_error", "This goal takes a short text entry.");
    case "before_after": {
      const v = toObject(value);
      const [baseline, current] = [toNumber(v?.baseline), toNumber(v?.current)];
      if (baseline !== null && current !== null) return { baseline, current };
      throw new HttpError(400, "validation_error", "This goal takes two numbers: before (baseline) and now (current).");
    }
    case "date": {
      if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
        const t = Date.parse(`${value.trim()}T00:00:00.000Z`);
        if (!Number.isNaN(t)) return new Date(t).toISOString();
      }
      throw new HttpError(400, "validation_error", "This goal takes the day it happened, as YYYY-MM-DD.");
    }
    case "incident":
      return checkIncident(value);
  }
}

const ISO_INSTANT = (v: unknown) => typeof v === "string" && !Number.isNaN(Date.parse(v));

function checkIncident(value: unknown): Record<string, unknown> {
  const bad = (msg: string) => new HttpError(400, "validation_error", msg);
  const v = toObject(value);
  if (!v) throw bad('This goal takes an incident object: { severity: "P1"-"P4", ... } or { deliverables: n }.');
  if (v.severity === undefined) {
    const n = toNumber(v.deliverables);
    if (n !== null && Number.isInteger(n) && n >= 0) return { deliverables: n };
    throw bad("Pass severity (P1-P4) for an incident, or deliverables (a whole number) for the period's count.");
  }
  const severity = typeof v.severity === "string" ? v.severity.trim().toUpperCase() : "";
  if (!(SEVERITIES as readonly string[]).includes(severity)) throw bad("severity must be P1, P2, P3 or P4.");
  const out: Record<string, unknown> = { severity };
  if (v.downtime !== undefined) {
    const downtime = toNumber(v.downtime);
    if (downtime === null || downtime < 0) throw bad("downtime is minutes, a number of 0 or more.");
    out.downtime = downtime;
  }
  for (const k of ["rca", "action"] as const) {
    if (v[k] === undefined) continue;
    if (typeof v[k] !== "string") throw bad(`${k} is text.`);
    const t = (v[k] as string).trim().slice(0, 4_000);
    if (t) out[k] = t;
  }
  if (v.preventive !== undefined) {
    if (v.preventive !== "open" && v.preventive !== "closed") throw bad('preventive is "open" or "closed".');
    out.preventive = v.preventive;
  }
  for (const k of ["resolvedAt", "writeUpAt"] as const) {
    if (v[k] === undefined) continue;
    if (!ISO_INSTANT(v[k])) throw bad(`${k} is a date and time (ISO 8601).`);
    out[k] = new Date(v[k] as string).toISOString();
  }
  return out;
}
