/**
 * What a COMPOSED plan's logged entries say, as the tier grader reads it.
 * Shared by the web grader and the MCP `grade_goal_tier` preview, so the two
 * can't count the same plan differently.
 *
 * The unit is the plan's PERIOD, never the entry: a period can be saved twice,
 * and a replaced plan's entries stay in the goal's history.
 */

import { fieldsForPeriodKey } from "./field-resolution.js";
import { resolvePeriodContent } from "./types.js";
import { buildCycleWindows, composedCycleBounds } from "./windows.js";

/** Budget for the per-period lines; the grading request allows 8,000 in all. */
const RECORDS_MAX = 3_500;
const VALUE_MAX = 200;
/** Name the periods in a list up to this many; past it, only count them. */
const NAMED_MAX = 12;

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const clip = (s) => {
  const t = String(s).trim().replace(/\s+/g, " ");
  return t.length > VALUE_MAX ? `${t.slice(0, VALUE_MAX - 1)}…` : t;
};
const asObj = (v) => (v && typeof v === "object" ? v : {});
const hasValue = (f, v) => (f.kind === "checkbox" ? v === true : v != null && v !== "");

function isComplete(fields, record) {
  const vals = asObj(record?.values);
  const required = fields.filter((f) => !f.optional);
  return required.length > 0
    ? required.every((f) => hasValue(f, vals[f.id]))
    : fields.some((f) => hasValue(f, vals[f.id]));
}

/** One record's fields. A blank optional field says nothing, so it is left out. */
function recordLine(name, fields, record) {
  const vals = asObj(record.values);
  const proof = asObj(record.evidence);
  const cells = fields
    .filter((f) => !f.optional || hasValue(f, vals[f.id]) || proof[f.id])
    .map((f) => {
      const v = vals[f.id];
      const shown =
        v == null || v === ""
          ? "—"
          : f.kind === "checkbox"
            ? v
              ? "yes"
              : "no"
            : `${clip(v)}${f.unit ? ` ${f.unit}` : ""}`;
      return `${f.label}: ${shown}${proof[f.id] ? ` [evidence: ${clip(proof[f.id])}]` : ""}`;
    });
  return `• ${name} — ${isComplete(fields, record) ? "COMPLETE" : "incomplete"}: ${cells.join("; ")}`;
}

function listed(names) {
  const more = names.length - NAMED_MAX;
  return names.slice(0, NAMED_MAX).join(", ") + (more > 0 ? ` and ${more} more` : "");
}

/** @param {Array} entries oldest first, so the last write for a period wins. */
export function planGradingText(spec, entries, now = Date.now()) {
  const records = new Map();
  for (const e of Array.isArray(entries) ? entries : []) {
    if (e?.value && typeof e.value === "object") records.set(e.value.periodKey ?? "", e.value);
  }
  if (records.size === 0) return "";

  const composed = asObj(spec?.composed);
  const cadence = composed.cadence;
  const cycle = buildCycleWindows({ entries, cadence, now, ...composedCycleBounds(spec) });
  if (!Array.isArray(cycle.windows)) {
    return [...records]
      .map(([key, r]) => recordLine(key || "record", fieldsForPeriodKey(spec, key), r))
      .join("\n");
  }

  const all = cycle.windows.map((w, i) => {
    const content = resolvePeriodContent(spec, i);
    const record = records.get(w.key);
    return {
      ...w,
      name: content.label ? `${w.key} ${content.label}` : w.key,
      record,
      complete: Boolean(record) && isComplete(content.fields, record),
    };
  });

  // An authored plan is as long as its document says, whenever it was typed
  // in. An open-ended cadence only counts from when tracking started, or from
  // the first thing logged when that isn't known.
  const authored = Boolean(composed.periods?.length || composed.periodCount);
  const first = authored
    ? 0
    : all.findIndex((w) => w.record || (cycle.trackingStart != null && w.state !== "before"));
  const counted = first < 0 ? [] : all.slice(first);
  const complete = counted.filter((w) => w.complete);
  const ended = counted.filter((w) => w.end <= now);
  const missing = ended.filter((w) => !w.complete);
  let streak = 0;
  for (let i = counted.findLastIndex((w) => w.record); i >= 0 && counted[i].complete; i -= 1) streak += 1;

  const over = ended.length === counted.length;
  const lines = [
    `Plan: ${complete.length} of ${counted.length} ${cadence} periods complete (every required field filled).`,
    over
      ? "The cycle is over."
      : `The cycle is still running: ${ended.length} of ${counted.length} periods have ended.`,
  ];
  if (missing.length > 0) lines.push(`Not complete: ${listed(missing.map((w) => w.name))}.`);
  lines.push(`Latest complete periods in a row: ${streak}.`);

  // Each field over the whole plan, so something that happened early (a
  // review in week 4) still counts when that week's line doesn't fit below.
  const totals = new Map();
  for (const w of counted) {
    for (const f of fieldsForPeriodKey(spec, w.key)) {
      if (!hasValue(f, asObj(w.record?.values)[f.id])) continue;
      if (!totals.has(f.id)) totals.set(f.id, { label: f.label, in: [] });
      totals.get(f.id).in.push(`${w.key} from ${isoDay(w.start)}`);
    }
  }
  if (totals.size > 0) {
    lines.push("Periods with each field filled:");
    for (const t of totals.values()) {
      const n = t.in.length;
      lines.push(`- ${t.label}: ${n} period${n === 1 ? "" : "s"}${n <= NAMED_MAX ? ` (${t.in.join(", ")})` : ""}`);
    }
  }

  lines.push(
    "How to judge: compare a tier that names a total, \"all\" or \"every period\" with the count of complete " +
      "periods above, not with the number of lines below. " +
      (over
        ? "The cycle is over, so there is no pace to allow for."
        : "Periods that have not ended are not missed.") +
      " A tier that describes a single period is met when the latest logged period satisfies it.",
  );

  const position = new Map(all.map((w, i) => [w.key, i]));
  const known = [...records.keys()].filter((k) => position.has(k.split("::")[0]));
  const ignored = [...records.keys()].filter((k) => !known.includes(k) && !k.startsWith("mgmt")).length;
  if (ignored > 0) {
    lines.push(`Ignored ${ignored} entr${ignored === 1 ? "y" : "ies"} logged for periods that are not in this plan.`);
  }

  const at = (k) => position.get(k.split("::")[0]);
  known.sort((a, b) => at(b) - at(a) || (a < b ? 1 : -1));
  let used = 0;
  let shown = 0;
  for (const key of known) {
    const w = all[at(key)];
    const name = (key === w.key ? w.name : key) + (w.start <= now && now < w.end ? " (current)" : "");
    const line = recordLine(name, fieldsForPeriodKey(spec, key), records.get(key));
    if (shown > 0 && used + line.length > RECORDS_MAX) break;
    lines.push(line);
    used += line.length;
    shown += 1;
  }
  if (shown < known.length) lines.push(`(${known.length - shown} earlier records not shown.)`);
  return lines.join("\n");
}
