/**
 * What an in-chat form shows and what its buttons send, for every way a
 * developer writes to eSpace Hubs from an assistant. One FormModel shape
 * covers them all, so the card needs a single renderer and a host without
 * cards still gets JSON the assistant can walk through.
 *
 * A form never saves by itself: each action names an existing write tool.
 * The card builds the arguments from the action's own `args` plus every
 * CHANGED field, written at the field's `path`; the write tool then checks
 * them the way it always does. Pure, unit-tested in mcp-forms.test.ts.
 */

import { handLoggedParts, weighsWholePlan } from "@espace-devhub/shared/goal-specs";
import type { GoalL1 } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { RawEntry } from "./data.js";
import { checklistState, periodForm, planGrid, pickWindow, type FormField as PeriodField } from "./entries.js";
import type { FieldControl, FieldOption, FormField, FormModel } from "./form-model.js";
import { loggingGuide, SEVERITIES, type LoggingGuide } from "./logging.js";
import { entriesOf, logTarget } from "./parts.js";
import { isDevelopmentPlan } from "./plan-goal.js";
import type { RecentWork } from "./recent-work.js";

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plain = (values: readonly (string | number)[]): FieldOption[] => values.map((v) => ({ value: v, label: String(v) }));

const MAX_BUTTON_OPTIONS = 5;
const oneOf = (options: FieldOption[]): FieldControl => (options.length <= MAX_BUTTON_OPTIONS ? "choice" : "select");

function notice(goalId: string | null, title: string, message: string, subtitle: string | null = null): FormModel {
  return { kind: "notice", goalId, title, subtitle, message, fields: [], actions: [] };
}

// ─── logging ─────────────────────────────────────────────────────────

function readingFields(guide: LoggingGuide, today: string, chosen?: string): FormField[] {
  const unit = guide.unit ? { unit: guide.unit } : {};
  const note: FormField = { path: ["note"], label: "Note", control: "textarea", value: "", maxLength: 2_000, more: true };
  // A day picked for the user is shown, and sent even if they leave it alone.
  const day: FormField = chosen
    ? { path: ["date"], label: "For", control: "date", value: chosen, always: true, required: true }
    : { path: ["date"], label: "For", control: "date", value: today, more: true };
  switch (guide.valueShape) {
    case "amount":
      return [{ path: ["value"], label: "Amount to add", control: "number", value: 1, always: true, required: true, ...unit }, day, note];
    case "scale":
      return [{ path: ["value"], label: "Score", control: "choice", options: plain([1, 2, 3, 4, 5]), value: null, required: true }, day, note];
    case "text":
      return [{ path: ["value"], label: "Entry", control: "textarea", value: "", required: true, maxLength: 8_000 }, day];
    case "before_after":
      return [
        { path: ["value", "baseline"], label: "Before", control: "number", value: null, required: true, ...unit },
        { path: ["value", "current"], label: "Now", control: "number", value: null, required: true, ...unit },
        day,
        note,
      ];
    case "date":
      return [{ path: ["value"], label: "Day it happened", control: "date", value: today, always: true, required: true }, note];
    case "incident":
      return [
        { path: ["value", "severity"], label: "Severity", control: "choice", options: plain(SEVERITIES), value: null, required: true },
        { path: ["value", "downtime"], label: "Downtime", control: "number", value: null, min: 0, unit: "minutes" },
        { path: ["value", "rca"], label: "Root cause", control: "textarea", value: "", maxLength: 4_000, more: true },
        { path: ["value", "action"], label: "Follow-up action", control: "textarea", value: "", maxLength: 4_000, more: true },
        {
          path: ["value", "preventive"],
          label: "Preventive work",
          control: "choice",
          options: [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }],
          value: null,
          more: true,
        },
        day,
        note,
      ];
    default:
      return [];
  }
}

function periodFieldToForm(f: PeriodField, saved: unknown): FormField {
  const base = {
    path: ["values", f.id],
    label: f.label,
    value: saved ?? null,
    required: !f.optional && !f.automatic,
    clear: null,
    ...(f.unit ? { unit: f.unit } : {}),
    ...(f.help ? { help: f.help } : {}),
    ...(f.automatic ? { readOnly: true } : {}),
  };
  switch (f.kind) {
    case "checkbox":
      return { ...base, control: "toggle", value: saved === true };
    case "counter":
    case "number":
      return { ...base, control: "number" };
    case "scale":
      return { ...base, control: "choice", options: plain([1, 2, 3, 4, 5]) };
    case "date":
      return { ...base, control: "date" };
    case "select": {
      const options = plain(f.options ?? []);
      return { ...base, control: oneOf(options), options };
    }
    case "link":
      return { ...base, control: "link" };
    default:
      return { ...base, control: "textarea", maxLength: 8_000 };
  }
}

export interface LogFormInput {
  goal: { id: string; title: string };
  spec: Obj | null;
  entries: RawEntry[];
  answers: Obj;
  now: number;
  period?: string | number;
  /** For a reading: the day (YYYY-MM-DD) it is for, when it isn't today. */
  day?: string;
}

/** A goal's forms: one, or one for each hand-logged part of a scorecard. */
export function logForms(input: LogFormInput): FormModel[] {
  const { goal, spec, entries } = input;
  const parts = handLoggedParts(spec, goal.id);
  if (parts.length === 0) return [logForm(input)];
  return parts.map((p) => {
    const target = logTarget(spec, goal.id, p.index + 1);
    const form = logForm({ ...input, goal: { id: goal.id, title: `${goal.title}: ${p.label}` }, spec: target.spec, entries: entriesOf(target, entries), answers: {} });
    return { ...form, actions: form.actions.map((a) => ({ ...a, args: { ...a.args, part: p.index + 1 } })) };
  });
}

/** The form that logs one goal, whatever its tracker, or why it can't be logged. */
export function logForm({ goal, spec, entries, answers, now, period, day }: LogFormInput): FormModel {
  const guide = loggingGuide(spec, { answers });
  if (!spec || !guide.tracker) {
    return notice(goal.id, goal.title, "This goal has no tracker yet.");
  }
  const approval = obj(spec.approval)?.status;
  if (approval === "pending") return notice(goal.id, goal.title, "This tracker is waiting for approval. It can be filled once it's approved.");
  if (approval === "rejected") return notice(goal.id, goal.title, "This tracker was sent back. Set it up again before logging.");

  if (guide.tracker === "COMPOSED") {
    const grid = planGrid(spec, entries, now);
    const idx = pickWindow(grid, period);
    const form = periodForm(spec, grid, idx, entries);
    const periods = grid.windows
      .filter((w) => w.state !== "future")
      .map((w) => ({ number: w.number, label: w.label, state: w.state, selected: w.number === form.window?.number }));
    if (form.window && form.window.state === "future") {
      return { ...notice(goal.id, goal.title, `${form.window.label} hasn't started yet.`), periods };
    }
    const subtitle = [form.window?.label, form.title !== form.window?.label ? form.title : null].filter(Boolean).join(" · ") || null;
    const writable = form.fields.some((f) => !f.automatic);
    return {
      kind: "log",
      goalId: goal.id,
      title: goal.title,
      subtitle,
      message: form.prompt,
      fields: form.fields.flatMap((f) => [
        periodFieldToForm(f, form.values[f.id]),
        {
          path: ["evidence", f.id],
          label: `Evidence for ${f.label}`,
          control: "text" as const,
          value: typeof form.evidence[f.id] === "string" ? form.evidence[f.id] : "",
          maxLength: 4_000,
          clear: null,
          more: true,
        },
      ]),
      actions: writable || form.fields.length > 0
        ? [{
            label: form.saved ? "Update" : "Save",
            tool: "fill_period",
            args: { goal_id: goal.id, ...(form.window ? { period: form.window.number } : {}) },
            style: "primary",
          }]
        : [],
      periods,
    };
  }

  if (guide.logWith === "update_checklist") {
    const state = checklistState(spec, entries, answers, now);
    const done = state.items.filter((i) => i.done).length;
    return {
      kind: "log",
      goalId: goal.id,
      title: goal.title,
      subtitle: [state.periodKey, `${done} of ${state.items.length} done`].filter(Boolean).join(" · "),
      message: guide.prompt,
      fields: [
        {
          path: ["check"],
          uncheckPath: ["uncheck"],
          label: "Items",
          control: "checklist",
          value: null,
          options: state.items.map((i) => ({ value: i.id, label: i.label, checked: i.done })),
        },
        { path: ["add"], label: "Add items, one per line", control: "lines", value: [], more: state.items.length > 0 },
      ],
      actions: [{ label: "Save", tool: "update_checklist", args: { goal_id: goal.id }, style: "primary" }],
    };
  }

  if (!guide.loggable) return notice(goal.id, goal.title, guide.reason ?? "There is nothing to log by hand for this goal.");
  const last = entries[0];
  return {
    kind: "log",
    goalId: goal.id,
    title: goal.title,
    subtitle: last ? `Last logged ${isoDay(last.ts)}` : "Nothing logged yet",
    message: guide.prompt,
    fields: readingFields(guide, isoDay(now), day),
    actions: [{ label: "Log", tool: "record_reading", args: { goal_id: goal.id }, style: "primary" }],
  };
}

/** Numbers of the plan periods that are past and empty, oldest first. */
export function owedPeriods(spec: Obj | null, entries: RawEntry[], now: number): number[] {
  if (spec?.widget !== "COMPOSED") return [];
  return planGrid(spec, entries, now).windows.filter((w) => w.state === "owed").map((w) => w.number);
}

// ─── a tracker's setup questions ─────────────────────────────────────

const asList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" && v ? [v] : [];

const isAnswered = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== "");

/** The context questions as a form, or null when the tracker asks none. */
export function contextForm(
  goal: { id: string; title: string },
  spec: Obj | null,
  answers: Obj,
  work: Pick<RecentWork, "repos" | "labels">,
): FormModel | null {
  const questions = loggingGuide(spec).contextQuestions;
  if (questions.length === 0) return null;
  const required = obj(spec?.context)?.required === true;
  const fields = questions.map((q): FormField => {
    const saved = answers[q.id];
    const base = { path: ["answers", q.id], label: q.prompt || q.id, required, clear: null };
    switch (q.kind) {
      case "number":
        return { ...base, control: "number", value: saved ?? null };
      case "select": {
        const options = plain(q.options ?? []);
        return { ...base, control: oneOf(options), options, value: saved ?? null };
      }
      case "repo_select":
      case "label_select": {
        const chosen = asList(saved);
        const seen = q.kind === "repo_select" ? work.repos : work.labels;
        return { ...base, control: "multi", options: plain([...new Set([...chosen, ...seen])]), allowOther: true, value: chosen };
      }
      case "list":
      case "resource_link":
        return { ...base, control: "lines", value: asList(saved) };
      default:
        return { ...base, control: "textarea", value: typeof saved === "string" ? saved : "", maxLength: 8_000 };
    }
  });
  const open = questions.filter((q) => !isAnswered(answers[q.id])).length;
  return {
    kind: "context",
    goalId: goal.id,
    title: goal.title,
    subtitle: open > 0 ? `${open} setup question${open === 1 ? "" : "s"} to answer` : "Setup answered",
    message: null,
    fields,
    actions: [{ label: "Save answers", tool: "answer_goal_context", args: { goal_id: goal.id }, style: "primary" }],
  };
}

export function needsContext(spec: Obj | null, answers: Obj): boolean {
  return (
    obj(spec?.context)?.required === true &&
    loggingGuide(spec).contextQuestions.some((q) => !isAnswered(answers[q.id]))
  );
}

// ─── goals ───────────────────────────────────────────────────────────

const PRIORITIES: FieldOption[] = [
  { value: "", label: "None" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

/** Create (no goalId) or edit a goal or an objective. */
export function goalForm(
  l1s: GoalL1[],
  input: { goalId?: string; parentId?: string; level?: "goal" | "objective" },
): FormModel {
  const l1 = input.goalId ? l1s.find((x) => x.id === input.goalId) : undefined;
  const parent = input.goalId
    ? l1s.find((x) => x.l2s.some((g) => g.id === input.goalId))
    : l1s.find((x) => x.id === input.parentId);
  const l2 = parent?.l2s.find((g) => g.id === input.goalId);
  const current = l1 ?? l2;
  if (input.goalId && !current) {
    throw new HttpError(404, "not_found", "No goal with that id among your own goals. Use list_goals to find it.");
  }
  if (input.parentId && !input.goalId && !parent) {
    throw new HttpError(404, "not_found", "No objective with that id. Use list_goals to find it.");
  }
  // With no objective to put a goal under, the first thing to add is one.
  const objective = current ? Boolean(l1) : input.level === "objective" || l1s.length === 0;
  const editing = Boolean(current);

  // Weight left in the group, so a new goal starts from a sensible number.
  // Goals weighed across the whole plan count every goal, not just this objective's.
  const wholePlan = !objective && weighsWholePlan(l1s);
  const siblings = objective ? l1s : wholePlan ? l1s.flatMap((x) => x.l2s) : (parent?.l2s ?? []);
  const others = siblings.filter((s) => s.id !== input.goalId).reduce((n, s) => n + (s.weightage || 0), 0);
  const left = Math.max(0, 100 - others);
  const knowsGroup = objective || wholePlan || Boolean(parent);

  const fields: FormField[] = [];
  if (!editing && !objective) {
    const options = l1s.map((x) => ({ value: x.id, label: x.title }));
    fields.push({
      path: ["parent_id"],
      label: "Objective",
      control: oneOf(options),
      options,
      value: parent?.id ?? (l1s.length === 1 ? l1s[0]!.id : null),
      required: true,
      always: true,
    });
  }
  fields.push(
    { path: ["title"], label: "Title", control: "text", value: current?.title ?? "", required: true, maxLength: 1_000 },
    {
      path: ["weightage"],
      label: "Weight",
      control: "number",
      value: current?.weightage ?? (knowsGroup ? left : null),
      always: !editing,
      unit: "%",
      min: 0,
      max: 100,
      step: 5,
      ...(knowsGroup ? { help: wholePlan ? `The plan's other goals add up to ${others}%.` : `The others here add up to ${others}%.` } : {}),
    },
  );
  if (!objective) {
    fields.push(
      { path: ["due_date"], label: "Due", control: "date", value: l2?.dueDate || null },
      { path: ["priority"], label: "Priority", control: "choice", options: PRIORITIES, value: l2?.priority ?? "", clear: "" },
      { path: ["start_date"], label: "Starts", control: "date", value: l2?.startDate || null, more: true },
    );
  }
  fields.push(
    { path: ["description"], label: "Description", control: "textarea", value: current?.description ?? "", maxLength: 8_000, clear: "", more: true },
    { path: ["rubric"], label: "How it is graded", control: "textarea", value: current?.rubric ?? "", maxLength: 8_000, clear: "", more: true },
    { path: ["category"], label: "Category", control: "text", value: current?.category ?? "", maxLength: 200, clear: "", more: true },
    { path: ["code"], label: "Goal code", control: "text", value: current?.code ?? "", maxLength: 200, clear: "", more: true },
  );
  const noun = objective ? "objective" : "goal";
  return {
    kind: "goal",
    goalId: current?.id ?? null,
    title: editing ? `Edit ${noun}` : `New ${noun}`,
    subtitle: current?.title ?? null,
    message: !editing && objective && input.level !== "objective" ? "Goals sit under an objective, so start with one." : null,
    fields,
    actions: [
      editing
        ? { label: "Save changes", tool: "update_goal", args: { goal_id: current!.id }, style: "primary" }
        : { label: `Add ${noun}`, tool: "create_goal", args: {}, style: "primary" },
    ],
  };
}

// ─── trackers ────────────────────────────────────────────────────────

/** Choose how a goal is tracked: let the analyst pick, or describe it. */
export function trackerSetupForm(
  goal: { id: string; title: string },
  current: string | null,
  /** The user may send a plan document to the composer. */
  documents = true,
): FormModel {
  const args = { goal_id: goal.id };
  const replaces = current ? "Saving a new tracker replaces the current one. Logged entries stay." : null;
  const plan = documents && isDevelopmentPlan(goal.title);
  const base = {
    kind: "tracker" as const,
    goalId: goal.id,
    title: goal.title,
    subtitle: current ? `Tracked now: ${current}` : "No tracker yet",
  };
  if (plan) {
    return {
      ...base,
      message: ["Upload your plan. The tracker is built from its periods and milestones.", replaces].filter(Boolean).join(" "),
      fields: [{ path: ["document_text"], label: "Your development plan", control: "document", value: "" }],
      actions: [
        {
          label: "Build the tracker",
          tool: "preview_tracker",
          args: { ...args, mode: "describe" },
          style: "primary",
          requires: ["document_text"],
        },
      ],
    };
  }
  return {
    ...base,
    message: replaces,
    fields: [
      {
        path: ["description"],
        label: "What to track, in your words",
        control: "textarea",
        value: "",
        maxLength: 2_000,
        help: "For example: one talk each quarter, with a link to the slides.",
        more: true,
      },
      ...(documents
        ? [{ path: ["document_text"], label: "Plan document, if you have one", control: "document" as const, value: "", more: true }]
        : []),
    ],
    actions: [
      { label: "Suggest a tracker", tool: "preview_tracker", args: { ...args, mode: "analyze" }, style: "primary", fields: [] },
      {
        label: "Build my own",
        tool: "preview_tracker",
        args: { ...args, mode: "describe" },
        style: "secondary",
        requires: ["description"],
      },
    ],
  };
}
