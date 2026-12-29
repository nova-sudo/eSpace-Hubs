/**
 * Where the marks of one panel of a composed chart stand, in percent of the
 * plot, and the lines of its scale. Pure.
 */

import { floorOf, linePaths } from "./chart-geometry.js";

/** Three to five round numbers around what is drawn. */
export function ticksFor(low, high, whole) {
  const range = high - low || 1;
  const size = 10 ** Math.floor(Math.log10(range / 4));
  let step = [1, 2, 5, 10].map((n) => n * size).find((n) => range / n <= 4);
  if (whole) step = Math.max(1, step);
  const from = Math.floor(low / step);
  const to = Math.max(from + 1, Math.ceil(high / step));
  // The rounding takes off what the multiplication leaves behind (0.30000000000000004).
  return Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
}

export function panelGeometry({ form, series, labels }) {
  const stacked = form === "stacked";
  const totals = labels.map((_, x) => series.reduce((n, s) => n + (s.values[x] ?? 0), 0));
  const values = [...(stacked ? totals : series.flatMap((s) => s.values)), ...(stacked ? [] : series.map((s) => s.target?.value))].filter((v) => v != null);
  const high = Math.max(...values, 0);
  const ticks = ticksFor(values.length ? floorOf(form, Math.min(...values), high) : 0, high, values.every(Number.isInteger));
  const [low, top] = [ticks[0], ticks.at(-1)];
  const at = (v) => ((v - low) / (top - low)) * 100;
  const below = labels.map(() => 0);
  return {
    ticks: ticks.map((value) => ({ value, at: at(value) })),
    series: series.map((s) => {
      const heights = s.values.map((v) => (v === null ? null : at(v)));
      const from = s.values.map((v, x) => {
        const start = below[x];
        if (stacked) below[x] += v ?? 0;
        return stacked ? at(start) : 0;
      });
      return { heights: stacked ? s.values.map((v) => (v ? at(v) - at(0) : null)) : heights, from, target: s.target && !stacked ? at(s.target.value) : null, ...linePaths(heights, at(0)) };
    }),
    /** Places where no series has a number. */
    empty: labels.map((_, x) => series.every((s) => s.values[x] === null)),
  };
}

const SLOTS = 4;

/** A colour slot per name. A name keeps its slot when others come and go, so a filter never repaints what stays. */
export function slotsFor(before, names) {
  const out = new Map();
  for (const n of names) if (before.has(n)) out.set(n, before.get(n));
  for (const n of names) {
    if (out.has(n)) continue;
    const taken = new Set(out.values());
    const free = Array.from({ length: SLOTS }, (_, i) => i + 1).find((i) => !taken.has(i));
    out.set(n, free ?? null);
  }
  return out;
}
