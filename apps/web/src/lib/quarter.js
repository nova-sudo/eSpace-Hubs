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
