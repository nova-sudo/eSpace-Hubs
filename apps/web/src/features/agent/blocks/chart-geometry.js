/**
 * Where a chart's points stand, in percent of the plot. Pure.
 * Every period has the same width, whatever the form, so the names under the
 * plot line up with the points.
 */

/** Only a line may leave zero out: a length says how much, a line how it moves. */
export function floorOf(form, low, high) {
  if (low < 0) return low;
  const range = high - low;
  if (form !== "line" || range === 0 || low <= high / 2) return 0;
  const step = 10 ** Math.floor(Math.log10(range));
  // The rounding takes off what the multiplication leaves behind (0.30000000000000004).
  return Math.max(0, Number((Math.floor((low - range * 0.25) / step) * step).toPrecision(12)));
}

/** Lines through heights in percent, broken where there is none. `zero`: how high zero is. */
export function linePaths(heights, zero = 0) {
  const runs = [];
  heights.forEach((h, i) => {
    if (h === null) return;
    if (i === 0 || heights[i - 1] === null) runs.push([]);
    runs.at(-1).push({ x: ((i + 0.5) / heights.length) * 100, y: 100 - h });
  });
  const path = (run) => run.map((d, i) => `${i ? "L" : "M"}${d.x.toFixed(2)} ${d.y.toFixed(2)}`).join(" ");
  const joined = runs.filter((r) => r.length > 1);
  const ground = (100 - Math.max(0, zero)).toFixed(2);
  return {
    line: joined.map(path).join(" "),
    area: joined.map((r) => `${path(r)} L${r.at(-1).x.toFixed(2)} ${ground} L${r[0].x.toFixed(2)} ${ground} Z`).join(" "),
    /** Alone between two gaps, so only a dot can show it. */
    alone: heights.map((h, i) => h !== null && (heights[i - 1] ?? null) === null && (heights[i + 1] ?? null) === null),
  };
}

export function chartGeometry({ form = "columns", points, target }) {
  const values = [...points.flatMap((p) => (p.value === null ? [] : [p.value])), ...(target ? [target.value] : [])];
  const high = Math.max(...values);
  const floor = floorOf(form, Math.min(...values), high);
  const top = high > floor ? high : floor + 1;
  const at = (value) => ((value - floor) / (top - floor)) * 100;
  const heights = points.map((p) => (p.value === null ? null : at(p.value)));
  // A line never crosses a period with nothing saved.
  return { floor, heights, target: target ? at(target.value) : null, ...linePaths(heights, at(0)) };
}
