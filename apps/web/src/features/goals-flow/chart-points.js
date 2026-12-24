/**
 * The readings a goal's chart draws, from its frozen snapshots. Pure.
 *
 * One bar per cadence window (its last reading). A goal seen in fewer than
 * three windows (a quarterly number in its first quarters) shows its weekly
 * readings instead, so the chart still says how it moved.
 */

export const MAX_POINTS = 12;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function numberOf(reading) {
  const raw = reading?.cumulative ?? reading?.weekContribution;
  const n = raw == null ? NaN : Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** "W41-2026" → "W41", "2026-Q3" → "Q3", "2026-07" → "Jul". */
export function shortWindow(label) {
  const s = String(label || "");
  const month = s.match(/^\d{4}-(\d{2})$/);
  if (month) return MONTHS[Number(month[1]) - 1] || s;
  return s.replace(/^\d{4}-/, "").replace(/-\d{4}$/, "");
}

/**
 * @param {Array} windows    `goalCompliance(...).windows`, any order
 * @param {Array} snapshots  newest first
 * @returns {Array<{ key, label, value }>} oldest first
 */
export function chartPoints(windows, snapshots, goalId) {
  const perWindow = (windows || [])
    .map((w) => ({ key: w.cadenceWindow, label: shortWindow(w.cadenceWindow), value: numberOf(w.reading) }))
    .filter((p) => p.value != null)
    .sort((a, b) => sortKey(a.key) - sortKey(b.key));
  if (perWindow.length >= 3) return perWindow.slice(-MAX_POINTS);
  const perWeek = (snapshots || [])
    .map((s) => ({ key: s.week, label: shortWindow(s.week), value: numberOf(s.goalReadings?.[goalId]) }))
    .filter((p) => p.key && p.value != null)
    .slice(0, MAX_POINTS)
    .reverse();
  return perWeek.length > perWindow.length ? perWeek : perWindow;
}

/** Year first, then the window's number, for every label shape in use. */
function sortKey(label) {
  const s = String(label);
  const year = Number(s.match(/\d{4}/)?.[0] || 0);
  const rest = s.replace(/\d{4}/, "").match(/\d+/g) || [];
  return year * 10_000 + Number(rest[0] || 0) * 100 + Number(rest[1] || 0);
}

/** The bar a good reading reaches: the tracker's target, else its first level. */
export function chartTarget(spec) {
  const target = spec?.source?.target || spec?.manual?.target;
  if (Number.isFinite(Number(target?.value)) && target?.value != null) {
    return { value: Number(target.value), op: target.op || null };
  }
  const scale = spec?.tierScale;
  if (Number.isFinite(scale?.achieved)) return { value: scale.achieved, op: scale.direction === "lower" ? "<=" : ">=" };
  return null;
}

/** Top of the axis: the tallest of the bars and the target, with headroom. */
export function chartMax(points, target) {
  return Math.max(0, target?.value ?? 0, ...points.map((p) => p.value)) * 1.12 || 1;
}
