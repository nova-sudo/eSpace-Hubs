/**
 * The form model shared by the server and the in-chat cards: its shape, the
 * form a card builds from a tracker preview, and buildArgs, the
 * rule for what a button sends. Browser-safe: import types only.
 */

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
  | "lines"
  /** A file, read by read_plan_document; sends its text. */
  | "document"
  /** A file to keep; sends `{ filename, content_base64 }`. */
  | "file";

/** Largest plan document a card sends: it travels inside one chat message. */
export const MAX_CARD_DOCUMENT_BYTES = 4 * 1024 * 1024;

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
  kind: "log" | "goal" | "context" | "tracker" | "tracker_preview" | "file" | "notice";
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

export const fieldKey = (path: string[]) => path.join(".");

// ─── trackers ────────────────────────────────────────────────────────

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

// ─── files ───────────────────────────────────────────────────────────

/** Pick a file and the plan period it belongs to. `periods` is empty when the plan has none. */
export function attachForm(goal: { id: string; title: string }, periods: FieldOption[], selected: string | null): FormModel {
  return {
    kind: "file",
    goalId: goal.id,
    title: goal.title,
    subtitle: null,
    message: null,
    fields: [
      ...(periods.length > 0
        ? [{ path: ["period_key"], label: "Period", control: "select" as const, value: selected, options: periods, required: true, always: true }]
        : []),
      { path: ["file"], label: "File", control: "file", value: null, required: true },
    ],
    actions: [{ label: "Attach file", tool: "attach_file", args: { goal_id: goal.id }, style: "primary" }],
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
 * by joined path; for a checklist, the ids now ticked). `missing` lists the keys of
 * fields that must be filled first.
 */
export function buildArgs(form: FormModel, action: FormAction, input: Record<string, unknown>): { args: Obj; missing: string[] } {
  const args = structuredClone(action.args);
  const missing: string[] = [];
  for (const f of form.fields) {
    const k = fieldKey(f.path);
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
    if (isEmpty(value) && action.requires?.includes(k)) missing.push(k);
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
      const k = fieldKey(f.path);
      if (!f.required || f.readOnly || (action.fields && !action.fields.includes(k))) continue;
      const value = Object.hasOwn(input, k) ? input[k] : f.value;
      if (isEmpty(value) && !missing.includes(k)) missing.push(k);
    }
  }
  return { args, missing };
}
