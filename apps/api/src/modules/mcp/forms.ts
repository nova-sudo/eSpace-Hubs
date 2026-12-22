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

import type { GoalL1 } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { MyGradesView, RawEntry } from "./data.js";
import { checklistState, periodForm, planGrid, pickWindow, type FormField as PeriodField } from "./entries.js";
import { loggingGuide, SEVERITIES, type LoggingGuide } from "./logging.js";
import type { RecentWork } from "./recent-work.js";
import type { TrackerPreview } from "./trackers.js";

type Obj = Record<string, unknown>;

export type FieldControl =
  | "text"
  | "textarea"
  | "number"
  | "date"
  | "link"
  | "toggle"
  /** One of a few options, shown as buttons. */
  | "choice"
  /** One of many options, shown as a menu. */
  | "select"
  /** Several of `options`, plus typed extras when `allowOther`; sends an array. */
  | "multi"
  /** Tick rows; sends the newly ticked ids at `path`, the unticked at `uncheckPath`. */
  | "checklist"
  /** One entry per line; sends an array. */
  | "lines";

export interface FieldOption {
  value: string | number;
  label: string;
  /** checklist: ticked now. */
  checked?: boolean;
}

export interface FormField {
  /** Where the value goes in the tool's arguments. */
  path: string[];
  label: string;
  control: FieldControl;
  value: unknown;
  required?: boolean;
  options?: FieldOption[];
  allowOther?: boolean;
  uncheckPath?: string[];
  unit?: string;
  help?: string;
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  /** Send the shown value even when the user didn't change it. */
  always?: boolean;
  /** What an emptied field sends; without it an emptied field is left out. */
  clear?: null | "";
  /** Shown behind "More" so the short path stays short. */
  more?: boolean;
  /** Shown but not editable (filled from GitHub or GitLab). */
  readOnly?: boolean;
}

export interface FormAction {
  label: string;
  tool: string;
  args: Obj;
  style: "primary" | "secondary" | "danger";
  /** Paths (joined with ".") this action sends; omitted = every field. */
  fields?: string[];
  /** Paths (joined with ".") that must be filled for this action. */
  requires?: string[];
}

export interface FormModel {
  kind: "log" | "goal" | "context" | "tracker" | "tracker_preview" | "grade" | "notice";
  goalId: string | null;
  title: string;
  subtitle: string | null;
  /** What the form asks, or why there is nothing to fill in. */
  message: string | null;
  fields: FormField[];
  actions: FormAction[];
  /** Plans: the periods the user can switch to. */
  periods?: Array<{ number: number; label: string; state: string; selected: boolean }>;
}

const key = (path: string[]) => path.join(".");
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plain = (values: readonly (string | number)[]): FieldOption[] => values.map((v) => ({ value: v, label: String(v) }));

const MAX_BUTTON_OPTIONS = 5;
const oneOf = (options: FieldOption[]): FieldControl => (options.length <= MAX_BUTTON_OPTIONS ? "choice" : "select");

function notice(goalId: string | null, title: string, message: string, subtitle: string | null = null): FormModel {
  return { kind: "notice", goalId, title, subtitle, message, fields: [], actions: [] };
}

// ─── logging ─────────────────────────────────────────────────────────

function readingFields(guide: LoggingGuide, today: string): FormField[] {
  const unit = guide.unit ? { unit: guide.unit } : {};
  const note: FormField = { path: ["note"], label: "Note", control: "textarea", value: "", maxLength: 2_000, more: true };
  const day: FormField = { path: ["date"], label: "For", control: "date", value: today, more: true };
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
}

/** The form that logs one goal, whatever its tracker, or why it can't be logged. */
export function logForm({ goal, spec, entries, answers, now, period }: LogFormInput): FormModel {
  const guide = loggingGuide(spec);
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

  if (!guide.loggable) return notice(goal.id, goal.title, guide.note);
  const last = entries[0];
  return {
    kind: "log",
    goalId: goal.id,
    title: goal.title,
    subtitle: last ? `Last logged ${isoDay(last.ts)}` : "Nothing logged yet",
    message: guide.prompt,
    fields: readingFields(guide, isoDay(now)),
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
  const siblings = objective ? l1s : (parent?.l2s ?? []);
  const others = siblings.filter((s) => s.id !== input.goalId).reduce((n, s) => n + (s.weightage || 0), 0);
  const left = Math.max(0, 100 - others);
  const knowsGroup = objective || Boolean(parent);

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
      ...(knowsGroup ? { help: `The others here add up to ${others}%.` } : {}),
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
export function trackerSetupForm(goal: { id: string; title: string }, current: string | null): FormModel {
  const args = { goal_id: goal.id };
  return {
    kind: "tracker",
    goalId: goal.id,
    title: goal.title,
    subtitle: current ? `Tracked now: ${current}` : "No tracker yet",
    message: current ? "Saving a new tracker replaces the current one. Logged entries stay." : null,
    fields: [
      {
        path: ["description"],
        label: "What to track, in your words",
        control: "textarea",
        value: "",
        maxLength: 2_000,
        help: "Only needed to build your own.",
      },
      { path: ["document_text"], label: "Plan document text", control: "textarea", value: "", maxLength: 20_000, more: true },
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

/** A previewed tracker with its Save button; the spec rides in the action. */
export function trackerSaveForm(goal: { id: string; title: string }, preview: TrackerPreview, spec: Obj): FormModel {
  return {
    kind: "tracker_preview",
    goalId: goal.id,
    title: goal.title,
    subtitle: [preview.kind, preview.cadence].filter(Boolean).join(" · ") || null,
    message: preview.untrackable ?? preview.howToLog,
    fields: [],
    actions: [
      {
        label: preview.needsApproval ? "Save and send for approval" : "Save tracker",
        tool: "save_tracker",
        args: { goal_id: goal.id, spec },
        style: "primary",
      },
      { label: "Try something else", tool: "open_tracker_setup", args: { goal_id: goal.id }, style: "secondary" },
    ],
  };
}

// ─── grades ──────────────────────────────────────────────────────────

/** "Seen" or "I disagree" on one manager grade. */
export function gradeForm(goal: { id: string; title: string }, grade: MyGradesView["grades"][number]): FormModel {
  const ack = obj(grade.ack);
  const args = { goal_id: goal.id };
  const note = typeof ack?.note === "string" ? ack.note : "";
  return {
    kind: "grade",
    goalId: goal.id,
    title: goal.title,
    subtitle: ack ? (ack.disagree === true ? "You disagreed" : "Seen") : "Waiting for your answer",
    message: grade.note || null,
    fields: [{ path: ["note"], label: "Why you disagree", control: "textarea", value: note, always: true, maxLength: 2_000 }],
    actions: [
      { label: "Seen", tool: "acknowledge_grade", args: { ...args, disagree: false }, style: "primary", fields: [] },
      { label: "I disagree", tool: "acknowledge_grade", args: { ...args, disagree: true }, style: "secondary", requires: ["note"] },
    ],
  };
}

// ─── building arguments ──────────────────────────────────────────────

const isEmpty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function put(target: Obj, path: string[], value: unknown): void {
  let at = target;
  for (const step of path.slice(0, -1)) {
    if (!Object.hasOwn(at, step)) at[step] = {};
    at = at[step] as Obj;
  }
  Object.defineProperty(at, path[path.length - 1]!, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * The arguments an action sends for what the user entered (`input`, keyed
 * by joined path; for a checklist, the ids now ticked). The rules the card
 * follows live here so the tests can run them against the real tools.
 */
export function buildArgs(form: FormModel, action: FormAction, input: Record<string, unknown>): { args: Obj; missing: string[] } {
  const args = structuredClone(action.args);
  const missing: string[] = [];
  for (const f of form.fields) {
    const k = key(f.path);
    if (f.readOnly || (action.fields && !action.fields.includes(k))) continue;
    const touched = Object.hasOwn(input, k);
    const value = touched ? input[k] : f.value;
    if (f.control === "checklist") {
      if (!touched) continue;
      const now = new Set(value as unknown[]);
      const tick = (f.options ?? []).filter((o) => !o.checked && now.has(o.value)).map((o) => o.value);
      const untick = (f.options ?? []).filter((o) => o.checked && !now.has(o.value)).map((o) => o.value);
      if (tick.length) put(args, f.path, tick);
      if (untick.length && f.uncheckPath) put(args, f.uncheckPath, untick);
      continue;
    }
    if (isEmpty(value) && action.requires?.includes(k)) missing.push(f.label);
    const changed = touched && !same(value, f.value);
    if (!changed && !f.always) continue;
    if (isEmpty(value)) {
      if (changed && f.clear !== undefined && !isEmpty(f.value)) put(args, f.path, f.clear);
      continue;
    }
    put(args, f.path, value);
  }
  // A plan period may be saved half-filled; everything else needs its required fields.
  if (action.tool !== "fill_period" && action.tool !== "answer_goal_context") {
    for (const f of form.fields) {
      const k = key(f.path);
      if (!f.required || f.readOnly || (action.fields && !action.fields.includes(k))) continue;
      const value = Object.hasOwn(input, k) ? input[k] : f.value;
      if (isEmpty(value) && !missing.includes(f.label)) missing.push(f.label);
    }
  }
  return { args, missing };
}
