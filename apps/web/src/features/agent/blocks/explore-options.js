/**
 * What the person can change on a composed chart, and the question that comes
 * out of it. The question goes back to the server, which counts again; the
 * agent isn't called. Pure.
 */

const RANGES = {
  last_30_days: "Last 30 days",
  last_90_days: "Last 90 days",
  this_quarter: "This quarter",
  this_year: "This year",
  last_12_months: "Last 12 months",
  last_year: "Last year",
};
const TIMES = { day: "By day", week: "By week", month: "By month", quarter: "By quarter" };
const FIELDS = { repo: "By repo", label: "By label", type: "By type", status: "By status" };
const FORMS = { line: "Line", area: "Area", columns: "Columns", rows: "Bars", stacked: "Stacked" };
const ALL = { repo: "All repos", label: "All labels", type: "All types", status: "Any status" };
const WORK = new Set(["pull_requests", "tickets", "builds"]);

const options = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));
const isWork = (ask) => ask.series.every((s) => WORK.has(s.of));
export const isOverTime = (ask) => !FIELDS[ask.by];

export const rangeOptions = (ask) => [...(ask.from || ask.to ? [{ value: "", label: "Chosen dates" }] : []), ...options(RANGES)];
export const rangeOf = (ask) => (ask.from || ask.to ? "" : (ask.range ?? "this_year"));
export const withRange = ({ from: _from, to: _to, ...ask }, range) => ({ ...ask, range });

/** What the axis can be. Without `by` the server picks week or month by the length of the time. */
export function byOptions(ask) {
  const fields = isWork(ask) && !ask.compare ? options(FIELDS).filter((o) => o.value !== ask.split) : [];
  return [...(ask.by ? [] : [{ value: "", label: "By time" }]), ...options(TIMES), ...fields];
}
/** A form for time doesn't fit groups, nor the other way round. */
export function withBy(ask, by) {
  const next = { ...ask, by };
  if (isOverTime(ask) !== isOverTime(next)) {
    delete next.form;
    if (!isOverTime(next)) delete next.add_up;
  }
  return next;
}

/** Shares and averages of several can't be stacked, and groups aren't joined by a line. */
const stacks = ({ panels }) => panels.every((p) => p.series.length > 1 && p.unit !== "%" && !/^(hours|rating)/.test(p.unit));
export const formOptions = (block) =>
  options(FORMS).filter(({ value }) => (value === "stacked" ? stacks(block) && !block.ask.compare : isOverTime(block.ask) || (value !== "line" && value !== "area")));

/** The filters worth showing: fields with something to choose between, or one that is on. */
export function filtersOf({ ask, choices }) {
  if (!isWork(ask)) return [];
  return Object.keys(ALL).flatMap((field) => {
    const on = ask.series[0].where?.[field] ?? "";
    // Only the builds that passed always pass.
    if (field === "status" && !on && ask.series.some((s) => s.show === "pass_rate")) return [];
    // Series that are filtered apart are the point of the chart.
    if (ask.series.some((s) => (s.where?.[field] ?? "") !== on)) return [];
    const values = choices[field] ?? [];
    const all = on && !values.includes(on) ? [on, ...values] : values;
    return all.length > 1 || on ? [{ field, value: on, options: [{ value: "", label: ALL[field] }, ...all.map((v) => ({ value: v, label: v }))] }] : [];
  });
}

export const withFilter = (ask, field, value) => ({
  ...ask,
  series: ask.series.map(({ where, ...s }) => {
    const { [field]: _old, ...others } = where ?? {};
    const next = value ? { ...others, [field]: value } : others;
    return Object.keys(next).length ? { ...s, where: next } : s;
  }),
});

/** What is behind one place on the axis, series by series. */
export function behind({ panels, items }, x) {
  const names = panels.flatMap((p) => p.series.map((s) => s.name));
  return names.map((name, s) => ({ name, items: items.filter((it) => it.x === x && it.s === s) })).filter((g) => g.items.length);
}
