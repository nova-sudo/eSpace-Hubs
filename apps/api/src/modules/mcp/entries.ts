/**
 * Pure helpers for logging the trackers whose entries have a shape of their
 * own, written exactly as their web widgets write them:
 *
 *   - MILESTONE            `{ items: [{ id, label, done, evidence? }] }`, the
 *                          latest entry owns the list.
 *   - RECURRING_MILESTONE  `{ periodKey, items }`, one list per period
 *                          (recurringPeriodKey of the spec's cadence).
 *   - COMPOSED             `{ periodKey, values, evidence, auto? }`, one
 *                          record per cycle window; the latest entry for a
 *                          window wins, so a save merges over it.
 *
 * Unit-tested in mcp-logging.test.ts.
 */

import {
  buildCycleWindows,
  composedCycleBounds,
  isSingleRecordWidget,
  recurringPeriodKey,
  resolvePeriodContent,
  specCadence,
} from "@espace-devhub/shared/goal-specs";
import { HttpError } from "../../middleware/error-handler.js";
import type { RawEntry } from "./data.js";
import { toNumber } from "./logging.js";

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

// ─── checklists ──────────────────────────────────────────────────────

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
  evidence?: string;
}

function cleanItems(raw: unknown): ChecklistItem[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .map(asObj)
    .filter((x): x is Obj => x != null && typeof x.id === "string")
    .map((x) => ({
      id: x.id as string,
      label: typeof x.label === "string" ? x.label : String(x.id),
      done: x.done === true,
      ...(typeof x.evidence === "string" && x.evidence ? { evidence: x.evidence } : {}),
    }));
}

/** Labels from list/text context answers, de-duplicated in question order. */
function listAnswers(spec: Obj, answers: Obj): string[] {
  const questions = Array.isArray(asObj(spec.context)?.questions) ? (asObj(spec.context)!.questions as unknown[]) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const qRaw of questions) {
    const q = asObj(qRaw);
    if (!q || (q.kind !== "list" && q.kind !== "text") || typeof q.id !== "string") continue;
    const raw = answers[q.id];
    const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/\r?\n/) : [];
    for (const r of items) {
      const label = typeof r === "string" ? r.trim() : "";
      if (!label || seen.has(label)) continue;
      seen.add(label);
      out.push(label);
    }
  }
  return out;
}

export interface ChecklistState {
  /** RECURRING_MILESTONE only: the period this list is for. */
  periodKey: string | null;
  items: ChecklistItem[];
  /** Where the list came from: saved, context answers, or the tracker's seed. */
  from: "saved" | "context" | "seed";
}

/**
 * The checklist as the widget shows it right now (milestone-items.js
 * resolveMilestoneItems): the saved list, else the user's list answers,
 * else the tracker's seed items. A one-time milestone list that was emptied
 * re-seeds; a recurring period's empty list stays empty.
 */
export function checklistState(spec: Obj, entries: RawEntry[], answers: Obj, now: number): ChecklistState {
  const widget = spec.widget;
  const manual = asObj(spec.manual);
  let periodKey: string | null = null;
  let stored: ChecklistItem[] | null = null;
  if (widget === "RECURRING_MILESTONE") {
    periodKey = recurringPeriodKey(now, str(manual?.cadence) ?? "quarterly");
    const latest = entries.find((e) => asObj(e.value)?.periodKey === periodKey);
    stored = latest ? cleanItems(asObj(latest.value)?.items) : null;
  } else {
    const latest = entries[0];
    stored = latest ? cleanItems(asObj(latest.value)?.items) : null;
    if (stored && stored.length === 0) stored = null;
  }
  if (stored) return { periodKey, items: stored, from: "saved" };
  const ctx = listAnswers(spec, answers);
  if (ctx.length > 0) {
    return { periodKey, items: ctx.map((label, i) => ({ id: `ctx-${i}`, label, done: false })), from: "context" };
  }
  const seed = Array.isArray(manual?.items) ? (manual!.items as unknown[]) : [];
  return {
    periodKey,
    items: seed.map((it, i) => ({
      id: `seed-${i}`,
      label: typeof it === "string" ? it : (str(asObj(it)?.label) ?? String(it)),
      done: false,
    })),
    from: "seed",
  };
}

export interface ChecklistEdit {
  check?: string[];
  uncheck?: string[];
  add?: string[];
  remove?: string[];
  evidence?: Record<string, string>;
}

/** Apply an edit, matching items by id or (case-insensitive) label. */
export function applyChecklistEdit(
  items: ChecklistItem[],
  edit: ChecklistEdit,
  newId: (i: number) => string,
): { items: ChecklistItem[]; changed: string[] } {
  let next = items.map((i) => ({ ...i }));
  const changed: string[] = [];
  const find = (ref: string) => {
    const r = ref.trim().toLowerCase();
    const hit = next.find((i) => i.id.toLowerCase() === r) ?? next.find((i) => i.label.trim().toLowerCase() === r);
    if (!hit) {
      throw new HttpError(
        400,
        "validation_error",
        `No checklist item "${ref}". Items: ${next.map((i) => `${i.id} (${i.label})`).join(", ") || "none"}.`,
      );
    }
    return hit;
  };
  for (const ref of edit.remove ?? []) {
    const hit = find(ref);
    next = next.filter((i) => i !== hit);
    changed.push(`removed ${hit.label}`);
  }
  (edit.add ?? []).forEach((label, i) => {
    const l = label.trim();
    if (!l) return;
    if (next.some((x) => x.label.trim().toLowerCase() === l.toLowerCase())) return;
    next.push({ id: newId(i), label: l, done: false });
    changed.push(`added ${l}`);
  });
  for (const ref of edit.check ?? []) {
    const hit = find(ref);
    if (!hit.done) changed.push(`checked ${hit.label}`);
    hit.done = true;
  }
  for (const ref of edit.uncheck ?? []) {
    const hit = find(ref);
    if (hit.done) changed.push(`unchecked ${hit.label}`);
    hit.done = false;
  }
  for (const [ref, text] of Object.entries(edit.evidence ?? {})) {
    const hit = find(ref);
    const t = text.trim();
    if (t) hit.evidence = t;
    else delete hit.evidence;
    changed.push(`evidence on ${hit.label}`);
  }
  if (changed.length === 0) throw new HttpError(400, "validation_error", "Nothing to change.");
  return { items: next, changed };
}

// ─── composed plans ──────────────────────────────────────────────────

export interface PlanWindow {
  /** 1-based, as a person counts periods. */
  number: number;
  key: string;
  label: string;
  start: string;
  end: string;
  state: string;
}

export interface PlanGrid {
  cadence: string | null;
  /** False for a plan with no cadence: one running record. */
  periodic: boolean;
  windows: PlanWindow[];
  currentIndex: number;
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function composedOf(spec: Obj): Obj {
  if (spec.widget !== "COMPOSED") {
    throw new HttpError(400, "validation_error", "This goal's tracker isn't a plan. Check get_goal's howToLog.");
  }
  return asObj(spec.composed) ?? {};
}

/** The plan's windows with their fill state, keyed like the website's stepper. */
export function planGrid(spec: Obj, entries: RawEntry[], now: number): PlanGrid {
  const composed = composedOf(spec);
  const cadence = str(composed.cadence);
  return gridOf(cadence, buildCycleWindows({ entries, cadence, now, ...composedCycleBounds(spec) }));
}

function gridOf(cadence: string | null, cycle: ReturnType<typeof buildCycleWindows>): PlanGrid {
  if (!cycle || cycle.mode === "pip") {
    return { cadence, periodic: false, windows: [], currentIndex: -1 };
  }
  const windows = (cycle.windows as Array<{ key: string; label: string; start: number; end: number; state: string }>).map(
    (w, i) => ({ number: i + 1, key: w.key, label: w.label, start: iso(w.start), end: iso(w.end - 1), state: w.state }),
  );
  return { cadence, periodic: true, windows, currentIndex: cycle.currentIndex as number };
}

/** A tracker's periods, whatever kind it is: a plan's, or the weeks, months or quarters it is logged in. */
export function periodGrid(spec: Obj, entries: RawEntry[], now: number): PlanGrid {
  if (spec.widget === "COMPOSED") return planGrid(spec, entries, now);
  const cadence = isSingleRecordWidget(str(spec.widget)) ? null : (specCadence(spec) as string | null);
  if (!cadence) return { cadence: "", periodic: false, windows: [], currentIndex: -1 };
  return gridOf(cadence, buildCycleWindows({ entries, cadence, now, ...composedCycleBounds(spec) }));
}

/** How the website keys an entry on the management half of a plan. */
const MANAGEMENT_KEY = "mgmt::";

/**
 * The management half of a lead's plan as a plan of its own, so the same
 * grid, form and merge serve it. Like the website, a half with no dates of
 * its own runs inside the main plan's current window.
 */
export function managementPlan(spec: Obj, entries: RawEntry[], now: number): { spec: Obj; entries: RawEntry[] } {
  const composed = composedOf(spec);
  const management = asObj(composed.management);
  if (!management || !str(management.cadence)) {
    throw new HttpError(400, "validation_error", "This plan has no management half.");
  }
  let bounds: Obj = {};
  if (!management.cycleStart || !management.cycleEnd) {
    const main = planGrid(spec, [], now);
    const window = main.periodic ? main.windows[main.currentIndex] : undefined;
    if (main.periodic && !window) {
      throw new HttpError(400, "validation_error", "Today is outside this plan's cycle.");
    }
    if (window) bounds = { cycleStart: window.start, cycleEnd: window.end };
  }
  return {
    spec: { ...spec, fields: management.fields ?? [], composed: { ...management, ...bounds } },
    entries: entries.flatMap((e) => {
      const v = asObj(e.value);
      const key = v?.periodKey;
      if (typeof key !== "string" || !key.startsWith(MANAGEMENT_KEY)) return [];
      return [{ ...e, value: { ...v, periodKey: key.slice(MANAGEMENT_KEY.length) } }];
    }),
  };
}

/** A management fill, keyed the way the website reads it back. */
export function asManagementEntry(value: Obj): Obj {
  return { ...value, periodKey: `${MANAGEMENT_KEY}${String(value.periodKey)}` };
}

/** Find a window by "current", its key, its 1-based number or its label. */
export function pickWindow(grid: PlanGrid, period: string | number | undefined): number {
  if (!grid.periodic) return -1;
  const ref = period === undefined ? "current" : String(period).trim();
  let idx = -1;
  if (ref.toLowerCase() === "current") idx = grid.currentIndex;
  else if (/^\d+$/.test(ref)) idx = Number(ref) - 1;
  else {
    const r = ref.toLowerCase();
    idx = grid.windows.findIndex((w) => w.key.toLowerCase() === r);
    if (idx < 0) idx = grid.windows.findIndex((w) => w.label.toLowerCase() === r);
  }
  if (idx < 0 || idx >= grid.windows.length) {
    const hint = grid.windows.slice(0, 6).map((w) => `${w.number} (${w.key})`).join(", ");
    throw new HttpError(
      400,
      "validation_error",
      ref.toLowerCase() === "current"
        ? "Today is outside this plan's cycle. Pass a period number or key."
        : `No period "${ref}" in this plan. Periods: ${hint}${grid.windows.length > 6 ? ", …" : ""}.`,
    );
  }
  return idx;
}

export interface FormField {
  id: string;
  kind: string;
  label: string;
  unit: string | null;
  optional: boolean;
  options: string[] | null;
  help: string | null;
  target: unknown;
  /** Filled from GitHub/GitLab on the website; not written from here. */
  automatic: boolean;
}

export interface PeriodForm {
  periodKey: string | null;
  window: PlanWindow | null;
  title: string | null;
  prompt: string | null;
  dueAt: string | null;
  detail: unknown;
  fields: FormField[];
  values: Obj;
  evidence: Obj;
  /** Provenance of automatic readings, carried forward on save. */
  auto: Obj | null;
  saved: boolean;
}

/** What one window asks for, and what is already saved for it. */
export function periodForm(spec: Obj, grid: PlanGrid, idx: number, entries: RawEntry[]): PeriodForm {
  const content = resolvePeriodContent(spec, grid.periodic ? idx : -1);
  const window = grid.periodic ? grid.windows[idx]! : null;
  const periodKey = window?.key ?? null;
  const latest = entries.find((e) => {
    const v = asObj(e.value);
    if (!v || !("values" in v || "evidence" in v || "periodKey" in v)) return false;
    return (v.periodKey ?? null) === periodKey;
  });
  const v = asObj(latest?.value);
  const fields = (content.fields as unknown as Obj[]).map((f) => ({
    id: String(f.id),
    kind: String(f.kind),
    label: String(f.label),
    unit: str(f.unit),
    optional: f.optional === true,
    options: Array.isArray(f.options) ? (f.options as string[]) : null,
    help: str(f.help),
    target: f.target ?? null,
    automatic: f.source != null,
  }));
  return {
    periodKey,
    window,
    title: content.label,
    prompt: content.prompt,
    dueAt: content.dueAt,
    detail: content.detail,
    fields,
    values: asObj(v?.values) ?? {},
    evidence: asObj(v?.evidence) ?? {},
    auto: asObj(v?.auto),
    saved: Boolean(latest),
  };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkFieldValue(f: FormField, value: unknown): unknown {
  const bad = (what: string) => new HttpError(400, "validation_error", `"${f.label}" (${f.id}) takes ${what}.`);
  if (value === null) return null;
  switch (f.kind) {
    case "checkbox":
      if (typeof value === "boolean") return value;
      if (value === "true" || value === "false") return value === "true";
      throw bad("true or false");
    case "counter":
    case "number": {
      const n = toNumber(value);
      if (n !== null) return n;
      throw bad("a number");
    }
    case "scale": {
      const n = toNumber(value);
      if (n !== null && Number.isInteger(n) && n >= 1 && n <= 5) return n;
      throw bad("a whole number from 1 to 5");
    }
    case "date":
      if (typeof value === "string" && DAY_RE.test(value.trim())) return value.trim();
      throw bad("a date as YYYY-MM-DD");
    case "select": {
      const hit = typeof value === "string" ? f.options?.find((o) => o.toLowerCase() === value.trim().toLowerCase()) : undefined;
      if (hit) return hit;
      throw bad(`one of: ${(f.options ?? []).join(", ")}`);
    }
    case "link":
      if (typeof value === "string" && /^https?:\/\/\S+$/i.test(value.trim())) return value.trim();
      throw bad("an http(s) link");
    default:
      if (typeof value === "string" && value.length <= 8_000) return value.trim();
      throw bad("text");
  }
}

/**
 * Merge a fill into what the window already holds (the latest record wins,
 * so a partial fill must carry the rest forward), checking every value
 * against its field. `null` clears a value or a piece of evidence.
 */
export function mergePeriodFill(
  form: PeriodForm,
  values: Obj,
  evidence: Record<string, string | null>,
): { value: Obj; changed: string[] } {
  const byId = new Map(form.fields.map((f) => [f.id, f]));
  const field = (id: string) => {
    const f = byId.get(id) ?? form.fields.find((x) => x.label.toLowerCase() === id.trim().toLowerCase());
    if (!f) {
      throw new HttpError(
        400,
        "validation_error",
        `No field "${id}" in this period. Fields: ${form.fields.map((x) => `${x.id} (${x.label})`).join(", ")}.`,
      );
    }
    return f;
  };
  const nextValues: Obj = { ...form.values };
  const nextEvidence: Obj = { ...form.evidence };
  const changed: string[] = [];
  for (const [id, raw] of Object.entries(values)) {
    const f = field(id);
    if (f.automatic) {
      throw new HttpError(400, "validation_error", `"${f.label}" is filled automatically from your connected tools.`);
    }
    const v = checkFieldValue(f, raw);
    if (v === null) delete nextValues[f.id];
    else nextValues[f.id] = v;
    changed.push(f.id);
  }
  for (const [id, raw] of Object.entries(evidence)) {
    const f = field(id);
    const t = typeof raw === "string" ? raw.trim().slice(0, 4_000) : "";
    if (t) nextEvidence[f.id] = t;
    else delete nextEvidence[f.id];
    if (!changed.includes(f.id)) changed.push(f.id);
  }
  if (changed.length === 0) throw new HttpError(400, "validation_error", "Nothing to save. Pass values or evidence.");
  const value: Obj = { values: nextValues, evidence: nextEvidence };
  if (form.auto && Object.keys(form.auto).length > 0) value.auto = form.auto;
  if (form.periodKey != null) value.periodKey = form.periodKey;
  return { value, changed };
}

/**
 * When the entry is FOR: now in the current window, else inside the window
 * (its midpoint), the same as the website's back-fill. Future windows wait.
 */
export function fillTimestamp(window: PlanWindow | null, now: number): Date {
  if (!window) return new Date(now);
  const start = Date.parse(`${window.start}T00:00:00.000Z`);
  const end = Date.parse(`${window.end}T23:59:59.999Z`);
  if (now >= start && now <= end) return new Date(now);
  if (start > now) {
    throw new HttpError(400, "validation_error", `${window.label} hasn't started yet.`);
  }
  return new Date(Math.floor((start + end) / 2));
}
