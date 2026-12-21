/**
 * Calendar quarters, in local time — the period the org's goals are judged on.
 * `{ key: "2026-Q4", label: "Q4 2026", startMs, endMs }`, end exclusive.
 */
export function quarterOf(now = Date.now()) {
  const d = new Date(now);
  const q = Math.floor(d.getMonth() / 3);
  return {
    key: `${d.getFullYear()}-Q${q + 1}`,
    label: `Q${q + 1} ${d.getFullYear()}`,
    startMs: new Date(d.getFullYear(), q * 3, 1).getTime(),
    endMs: new Date(d.getFullYear(), q * 3 + 3, 1).getTime(),
  };
}

/** This year's quarters up to and including the current one, oldest first. */
export function quartersToDate(now = Date.now()) {
  const d = new Date(now);
  const current = Math.floor(d.getMonth() / 3);
  return Array.from({ length: current + 1 }, (_, q) =>
    quarterOf(new Date(d.getFullYear(), q * 3, 1).getTime()),
  );
}

/** Rows whose `merged_at` falls inside the quarter. */
export function mergedInQuarter(mrs, quarter) {
  return (Array.isArray(mrs) ? mrs : []).filter((m) => {
    const ts = m?.merged_at ? new Date(m.merged_at).getTime() : NaN;
    return ts >= quarter.startMs && ts < quarter.endMs;
  });
}
