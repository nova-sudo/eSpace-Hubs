/**
 * What someone submitted for a goal, one item per period, in words: a plan's
 * deliverable with its evidence, a counter's entries with their notes, a
 * checklist's items. Pure: `get_goal` feeds it every saved entry.
 *
 * Plans and checklists save the whole record each time, so the newest save is
 * the submission and the ones before it are only counted as updates.
 */

import {
  buildCycleWindows,
  composedCycleBounds,
  isReplacedPlanEntry,
  isSingleRecordWidget,
  specCadence,
} from "@espace-devhub/shared/goal-specs";
import type { GoalFile, RawEntry } from "./data.js";
import { periodForm, planGrid, type PeriodForm } from "./entries.js";

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);

export interface SubmissionItem {
  date: string | null;
  text: string;
  note: string | null;
  /** Ticked or not, for a checklist's items. */
  done: boolean | null;
}

export interface Submission {
  key: string;
  /** "W48", or null when the goal has no periods. */
  label: string | null;
  start: string;
  end: string;
  /** The plan's own name for the period. */
  title: string | null;
  /** What the plan asked for. */
  due: string | null;
  /** Whether it is finished, when the tracker says. */
  done: boolean | null;
  /** A counter's sum. */
  total: number | null;
  unit: string | null;
  fields: Array<{ label: string; kind: string; value: string | null; evidence: string | null }>;
  items: SubmissionItem[];
  note: string | null;
  /** Names of the files attached to the period. */
  files: string[];
  /** Saves after the first one. */
  updates: number;
  /** What it says, in one line. */
  summary: string | null;
}

/** `earlier`: older submissions left out to keep the result small. */
export interface Submissions {
  list: Submission[];
  earlier: number;
}

/** The result carries this twice, under the 150,000 characters a chat app accepts. */
const MAX_CHARS = 35_000;
const MAX_TEXT = 1_500;
const MAX_SUMMARY = 160;

function clip(v: unknown, max = MAX_TEXT): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);

/** "Evidence: file names or links" is an instruction; "Evidence" is its name. */
const shortLabel = (label: string) => label.split(": ")[0]!.replace(/\s*\([^)]*\)$/, "").trim() || label;

function plain(v: unknown): string | null {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (Array.isArray(v)) return clip(v.map(plain).filter(Boolean).join(", "));
  return clip(v);
}

/** One saved value as words. */
function inWords(widget: string, value: unknown): string {
  const o = asObj(value);
  if (!o) return (widget === "SCALE" && typeof value === "number" ? `${value} of 5` : plain(value)) ?? "Entry";
  if ("baseline" in o || "current" in o) return `From ${plain(o.baseline) ?? "?"} to ${plain(o.current) ?? "?"}`;
  if (typeof o.deliverables === "number") return `${o.deliverables} ${o.deliverables === 1 ? "deliverable" : "deliverables"}`;
  if (typeof o.severity === "string") {
    const down = typeof o.downtime === "number" ? `, ${o.downtime} min down` : "";
    return [`${o.severity}${down}`, plain(o.rca) && `Cause: ${plain(o.rca)}`, plain(o.action) && `Action: ${plain(o.action)}`]
      .filter(Boolean).join(". ");
  }
  const values = asObj(o.values) ?? o;
  return clip(Object.entries(values).filter(([k]) => k !== "periodKey").map(([, v]) => plain(v)).filter(Boolean).join(", ")) ?? "Entry";
}

const itemOf = (widget: string, e: RawEntry): SubmissionItem => ({
  date: day(e.ts), text: inWords(widget, e.value), note: clip(e.note), done: null,
});

const checklistOf = (e: RawEntry | undefined): SubmissionItem[] | null => {
  const items = asObj(e?.value)?.items;
  if (!Array.isArray(items)) return null;
  return items.map(asObj).filter((x): x is Obj => x !== null).map((x) => ({
    date: null, text: clip(x.label) ?? "Item", note: clip(x.evidence), done: x.done === true,
  }));
};

const EMPTY = { title: null, due: null, done: null, total: null, unit: null, fields: [], items: [], note: null, files: [], updates: 0, summary: null };

type Window = { key: string; label: string | null; start: string; end: string };

function planPeriod(w: Window, form: PeriodForm, own: RawEntry[], rest: RawEntry[], files: string[]): Submission {
  const required = form.fields.filter((f) => f.kind === "checkbox" && !f.optional);
  const marker = required.length === 1 ? required[0]! : null;
  const deliverables = (asObj(form.detail)?.deliverables ?? []) as Array<{ label?: unknown }>;
  // A team half or a nested period keeps its own key: its newest save, in words.
  const newest = new Map<unknown, RawEntry>();
  for (const e of rest) {
    const key = asObj(e.value)?.periodKey ?? e.id;
    if (!newest.has(key)) newest.set(key, e);
  }
  return {
    ...EMPTY,
    ...w,
    title: clip(form.title),
    due: clip(deliverables.map((d) => clip(d?.label)).filter(Boolean).join(", ")) ?? clip(form.prompt),
    done: own.length > 0 && required.length > 0 ? required.every((f) => form.values[f.id] === true) : null,
    fields: form.fields.flatMap((f) => {
      const raw = form.values[f.id];
      const evidence = clip(form.evidence[f.id]);
      // The one required tick is already `done`; an optional "No" says nothing.
      const value = f === marker || (f.kind === "checkbox" && f.optional && raw !== true) ? null : plain(raw);
      return value || evidence
        ? [{ label: shortLabel(f.label), kind: f.kind, value: value && f.unit ? `${value} ${f.unit}` : value, evidence }]
        : [];
    }),
    items: [...newest.values()].map((e) => itemOf("COMPOSED", e)),
    note: clip(own[0]?.note),
    files,
    updates: Math.max(0, own.length - 1),
  };
}

function period(w: Window, widget: string, unit: string | null, entries: RawEntry[]): Submission {
  const checklist = checklistOf(entries[0]);
  if (checklist) {
    return {
      ...EMPTY, ...w, items: checklist, note: clip(entries[0]!.note), updates: entries.length - 1,
      done: checklist.length > 0 ? checklist.every((i) => i.done) : null,
    };
  }
  const sum = widget === "COUNTER" && entries.every((e) => typeof e.value === "number");
  return {
    ...EMPTY, ...w, unit,
    total: sum ? Math.round(entries.reduce((a, e) => a + (e.value as number), 0) * 100) / 100 : null,
    items: entries.map((e) => itemOf(widget, e)),
  };
}

function summaryOf(s: Submission): string | null {
  if (s.items.some((i) => i.done !== null)) return `${s.items.filter((i) => i.done).length} of ${s.items.length} done`;
  const said = s.fields.find((f) => f.kind !== "checkbox" && f.value)?.value;
  const item = s.total === null ? s.items[0]?.text : s.items.find((i) => i.note)?.note;
  return clip(said ?? s.fields.find((f) => f.evidence)?.evidence ?? item ?? s.note ?? s.files.join(", "), MAX_SUMMARY);
}

/** `entries` newest save first. `files` are the ones attached on the website. */
export function submissionsOf(spec: Obj | null, entries: RawEntry[], now: number, files: GoalFile[] = []): Submissions {
  if (!spec || entries.length + files.length === 0) return { list: [], earlier: 0 };
  const widget = typeof spec.widget === "string" ? spec.widget : "";
  const cadence = isSingleRecordWidget(widget) ? null : specCadence(spec);
  const live = entries.filter((e) => Number.isFinite(e.ts) && !isReplacedPlanEntry(e, cadence));
  const all = widget === "COMPOSED" ? fromPlan(spec, live, now, files) : fromReadings(spec, widget, cadence, live, now);
  return withinSize(all.map((s) => ({ ...s, summary: summaryOf(s) })));
}

function fromPlan(spec: Obj, entries: RawEntry[], now: number, files: GoalFile[]): Submission[] {
  const grid = planGrid(spec, entries, now);
  const keyOf = (e: RawEntry) => asObj(e.value)?.periodKey ?? null;
  // A nested period's or the team half's file belongs to the week around it.
  const filesOf = (key: string) => files.filter((f) => f.periodKey?.replace(/^mgmt::/, "").split("::")[0] === key).map((f) => f.name);
  if (!grid.periodic) {
    const newest = entries[0];
    if (!newest) return [];
    const own = entries.filter((e) => keyOf(e) === null);
    const w = { key: "all", label: null, start: day(newest.ts), end: day(newest.ts) };
    return [planPeriod(w, periodForm(spec, grid, -1, entries), own, entries.filter((e) => keyOf(e) !== null), files.map((f) => f.name))];
  }
  const keys = new Set<unknown>(grid.windows.map((w) => w.key));
  return grid.windows.flatMap((w, i) => {
    const own = entries.filter((e) => keyOf(e) === w.key);
    const rest = entries.filter((e) => !keys.has(keyOf(e)) && day(e.ts) >= w.start && day(e.ts) <= w.end);
    const attached = filesOf(w.key);
    if (own.length + rest.length + attached.length === 0) return [];
    const { key, label, start, end } = w;
    return [planPeriod({ key, label, start, end }, periodForm(spec, grid, i, entries), own, rest, attached)];
  }).reverse();
}

function fromReadings(spec: Obj, widget: string, cadence: string | null, entries: RawEntry[], now: number): Submission[] {
  const unitText = clip(asObj(spec.manual)?.unit);
  const cycle = cadence
    ? (buildCycleWindows({ entries, cadence, now, ...composedCycleBounds(spec) }) as {
        mode?: string; windows?: Array<{ key: string; label: string; start: number; end: number }>;
      } | null)
    : null;
  if (cycle && cycle.mode !== "pip" && Array.isArray(cycle.windows)) {
    return cycle.windows.flatMap((w) => {
      const inside = entries.filter((e) => e.ts >= w.start && e.ts < w.end);
      return inside.length === 0
        ? []
        : [period({ key: w.key, label: w.label, start: day(w.start), end: day(w.end - 1) }, widget, unitText, inside)];
    }).reverse();
  }
  const single = (e: RawEntry, group: RawEntry[]) =>
    period({ key: e.id, label: null, start: day(e.ts), end: day(e.ts) }, widget, unitText, group);
  // A one-off checklist is one record, however often it was saved.
  return checklistOf(entries[0]) ? [single(entries[0]!, entries)] : entries.map((e) => single(e, [e]));
}

function withinSize(all: Submission[]): Submissions {
  const list: Submission[] = [];
  let chars = 0;
  for (const s of all) {
    chars += JSON.stringify(s).length;
    if (chars > MAX_CHARS && list.length > 0) break;
    list.push(s);
  }
  return { list, earlier: all.length - list.length };
}
