/**
 * What changed between two frozen packets, from the flat goal rows every
 * version carries. Pure.
 */

/**
 * @param {Array} now     this packet's rows `{ goalId, title, tier, reading }`
 * @param {Array} before  the previous packet's rows
 * @returns {{ goalId, title, kind: "added"|"removed"|"grade"|"reading", from, to }[]}
 *          grades first, then readings, then goals added and removed.
 */
export function packetChanges(now = [], before = []) {
  const old = new Map(before.map((g) => [g.goalId, g]));
  const kept = new Set(now.map((g) => g.goalId));
  const out = { grade: [], reading: [], added: [], removed: [] };
  for (const g of now) {
    const was = old.get(g.goalId);
    const row = (kind, from, to) => out[kind].push({ goalId: g.goalId, title: g.title, kind, from, to });
    if (!was) row("added", null, g.reading ?? null);
    else if ((was.tier ?? null) !== (g.tier ?? null)) row("grade", was.tier ?? null, g.tier ?? null);
    else if ((was.reading ?? null) !== (g.reading ?? null)) row("reading", was.reading ?? null, g.reading ?? null);
  }
  for (const g of before) {
    if (!kept.has(g.goalId)) out.removed.push({ goalId: g.goalId, title: g.title, kind: "removed", from: g.reading ?? null, to: null });
  }
  return [...out.grade, ...out.reading, ...out.added, ...out.removed];
}
