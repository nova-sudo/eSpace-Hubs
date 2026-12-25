/**
 * Where everything in a weekly trend stands, for the width there is. Pure.
 * Drawn at its real size, so text never shrinks or needs scrolling: with less
 * room fewer weeks and values are named, and every point is still there.
 */

export const TREND_H = 180;
const TOP = 26;
const FLOOR = 150;
/** Under the lowest point, for its value. */
const UNDER = 26;
const NARROW = 420;
/** Longer than this and the points carry the bare number; the target names the unit. */
const LONG_TEXT = 8;
/** Generous widths of a character, bold and regular, at 12px. */
const BOLD = 7;
const PLAIN = 6.8;
const WEEK_W = 28;
const SHADE_MAX = 64;
/** The narrowest shade its two-line name can stand in. */
const SHADE_NAMED = 30;
/** Half the width of "reading", the longer line of a shade's name. */
const NAME_HALF = 21;

const round1 = (n) => Math.round(n * 10) / 10;
/** A line of text's box, from its baseline. */
const boxOf = (baseline) => [baseline - 11, baseline + 2];
const meet = ([a, b], [c, d]) => a < d && c < b;

/** Marks which of `items` can be named without touching: first, last and marked before the rest. */
function name(items, half) {
  const rank = (p, i) => (i === 0 || i === items.length - 1 ? 0 : p.marked ? 1 : 2);
  const shown = [];
  for (const p of items.map((x, i) => [x, rank(x, i)]).sort((a, b) => a[1] - b[1]).map(([x]) => x)) {
    if (shown.every((q) => Math.abs(q.x - p.x) >= half(p) + half(q) + 2)) shown.push(p);
  }
  return items.map((p) => ({ ...p, shown: shown.includes(p) }));
}

/** Runs of calendar weeks without a number, as `[first, last]`. */
function emptyRuns(read, lastWeek) {
  const known = [-1, ...read.map((p) => p.x), lastWeek + 1];
  return known.slice(1).flatMap((at, i) => (at - known[i] > 1 ? [[known[i] + 1, at - 1]] : []));
}

/**
 * @param {object} o  `points` and `target` of trendPoints, `targetText` with
 *                    its unit, and the `width` to fill
 */
export function trendGeometry({ points, target, targetText, width }) {
  const read = points.filter((p) => p.value !== null);
  const long = read.some((p) => p.text.length > LONG_TEXT);
  const textOf = (p) => (long ? String(round1(p.value)) : p.text);
  const half = (p) => (textOf(p).length * BOLD * (p.marked ? 1.15 : 1)) / 2;

  const lines = !target ? [] : width < NARROW || targetText.length > 10 ? ["Target", targetText] : [`Target ${targetText}`];
  const labelWidth = Math.max(0, ...lines.map((l) => l.length * PLAIN));
  const lastHalf = half(read.at(-1));
  const labelGap = Math.max(14, points.at(-1).value === null ? NAME_HALF : lastHalf + 2);
  const left = Math.max(18, points[0].value === null ? NAME_HALF : half(read[0]));
  const right = target ? labelGap + labelWidth : Math.max(NAME_HALF, lastHalf);
  const weeksWide = points.at(-1).x || 1;
  const step = (width - left - right) / weeksWide;
  const x = (week) => left + week * step;

  const values = [...read.map((p) => p.value), ...(target ? [target.value] : [])];
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const y = (value) => FLOOR - UNDER - ((value - low) / span) * (FLOOR - UNDER - TOP);
  const targetY = target ? y(target.value) : null;
  const onTarget = (box) => targetY !== null && meet(box, [targetY - 1, targetY + 1]);

  const dots = name(
    points.flatMap((p, i) => {
      if (p.value === null) return [];
      const at = y(p.value);
      const next = points[i + 1]?.joins ? points[i + 1] : null;
      const valley = p.joins && points[i - 1].value > p.value && next?.value > p.value;
      const above = at - 12;
      const below = at + (p.marked ? 24 : 20);
      const [first, second] = valley ? [below, above] : [above, below];
      return [{ week: p.week, marked: p.marked, joins: p.joins, text: textOf(p), half: half(p), x: x(p.x), y: at, labelY: onTarget(boxOf(first)) ? second : first }];
    }),
    (d) => d.half,
  );

  const runs = emptyRuns(read, points.at(-1).x).map(([from, to]) => {
    const w = (to - from) * step + Math.min(step * 0.92, SHADE_MAX);
    const middle = (x(from) + x(to)) / 2;
    const start = Math.max(0, middle - w / 2);
    return { x: start, w: Math.min(middle + w / 2, x(weeksWide) + labelGap) - start, middle };
  });
  const named = runs.every((g) => g.w >= SHADE_NAMED);
  const gaps = runs.map((g) => {
    const beside = [dots.findLast((d) => d.x < g.middle), dots.find((d) => d.x > g.middle)].filter(Boolean);
    const free = ([a, b]) => {
      const box = [boxOf(a)[0], boxOf(b)[1]];
      return !onTarget(box) && beside.every((d) => !meet(box, boxOf(d.labelY)));
    };
    const places = [TOP + 4, FLOOR - 24, (TOP + FLOOR) / 2].map((at) => [at, at + 14]);
    return { ...g, named, nameY: places.find(free) ?? places[0] };
  });

  return {
    line: dots.map((d) => `${d.joins ? "L" : "M"}${d.x.toFixed(1)} ${d.y.toFixed(1)}`).join(" "),
    dots,
    gaps,
    /** The shades are too narrow for their name, so a line under the chart says it. */
    explainShade: runs.length > 0 && !named,
    shade: { y: TOP - 14, h: FLOOR - TOP + 14 },
    weeks: name(points.map((p) => ({ text: p.week.split("-")[0], x: x(p.x), marked: p.marked })), () => WEEK_W / 2),
    weekY: FLOOR + 24,
    target: target ? { y: targetY, x1: left, x2: x(weeksWide) + labelGap - 6, labelX: x(weeksWide) + labelGap, labelWidth, lines } : null,
  };
}
