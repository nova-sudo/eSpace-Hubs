/**
 * Is a period only partly filled? Pure.
 *
 * A window counts as logged once it has an entry, whatever the entry holds.
 * That rule feeds grading and stays; this says out loud when a checklist has
 * unticked items, or a plan's period has required fields still empty, so
 * "logged" doesn't pass for "finished".
 */

import { resolvePeriodContent, SPEC_KINDS } from "@espace-devhub/shared/goal-specs";

const isBlank = (field, value) => (field.kind === "checkbox" ? value !== true : value == null || value === "");

function latestFor(entries, w) {
  let found = null;
  for (const e of entries || []) {
    const v = e?.value;
    if (!v || typeof v !== "object") continue;
    if (v.periodKey ? v.periodKey === w.key : e.ts >= w.start && e.ts < w.end) found = v;
  }
  return found;
}

/**
 * @param {object} spec
 * @param {Array}  entries  oldest first
 * @param {{key:string,start:number,end:number}} w  a `buildCycleWindows` window
 * @param {number} index    its position in the cycle
 * @returns {{ done:number, total:number, unit:"items"|"fields" }|null} null when
 *          the period is empty, complete, or of a kind that has no parts
 */
export function partlyFilled(spec, entries, w, index) {
  if (!spec || !w) return null;
  let record = latestFor(entries, w);
  // A plan's record names its period, but a window fills by date: another
  // quarter's record saved in this one counts it as logged while its own form
  // is empty. Say 0 filled instead of nothing.
  if (!record && spec.widget === SPEC_KINDS.COMPOSED && w.state === "filled") record = {};
  if (!record) return null;
  if (spec.widget === SPEC_KINDS.RECURRING_MILESTONE) {
    const items = Array.isArray(record.items) ? record.items : [];
    return parts(items.filter((it) => it?.done).length, items.length, "items");
  }
  if (spec.widget === SPEC_KINDS.COMPOSED) {
    const all = resolvePeriodContent(spec, index)?.fields || [];
    // A field read from GitHub fills itself; an optional one may stay empty.
    const mine = all.filter((f) => !f.optional && !f.source);
    const values = record.values || {};
    return parts(mine.filter((f) => !isBlank(f, values[f.id])).length, mine.length, "fields");
  }
  return null;
}

/** "partly filled, 3 of 7 fields", or "nothing filled in yet". */
export const partlyWords = (p) => (p.done === 0 ? "nothing filled in yet" : `partly filled, ${p.done} of ${p.total} ${p.unit}`);

const parts = (done, total, unit) => (total > 0 && done < total ? { done, total, unit } : null);

/** Every partly filled window of a cycle, by window key. */
export function partlyFilledWindows(spec, entries, cycle) {
  const out = new Map();
  (cycle?.windows || []).forEach((w, i) => {
    if (w.state !== "filled") return;
    const p = partlyFilled(spec, entries, w, i);
    if (p) out.set(w.key, p);
  });
  return out;
}
