/** Where a projection's marks stand, in percent of the plot. The maths is the shared what-if.js. Pure. */

import { landsAt } from "@espace-devhub/shared/goal-specs";

export function whatIfGeometry({ have, start, now, end, every, most, limit, levels, history }, per) {
  const total = landsAt({ have, per, now, end, every });
  // The scale holds the most the slider can reach, so it stands still while the slider moves. A far end is cut off.
  const goal = Math.max(...levels.map((l) => l.value), have);
  const top = Math.max(1, Math.min(landsAt({ have, per: most, now, end, every }), goal * (limit ? 2 : 1.6)), goal) * 1.06;
  const x = (at) => ((at - start) / (end - start)) * 100;
  const y = (v) => 100 - Math.min(100, (v / top) * 100);
  const point = (at, v) => `${x(at).toFixed(2)} ${y(v).toFixed(2)}`;
  // From where it cuts the top, a steep line leaves the plot instead of bending.
  const cut = total > top ? now + ((end - now) * (top - have)) / (total - have) : end;
  return {
    total,
    now: x(now),
    have: y(have),
    end: total > top ? null : y(total),
    past: `M${point(start, 0)} ${[...history, { at: now, value: have }].map((h) => `L${point(h.at, h.value)}`).join(" ")}`,
    ahead: `M${point(now, have)} L${point(cut, Math.min(total, top))}`,
    levels: spread(levels.map((l) => ({ ...l, y: y(l.value) }))),
  };
}

/** Names of levels close together are pushed apart; `label` is where the name stands. */
function spread(levels, gap = 11) {
  let last = Infinity;
  return [...levels].sort((a, b) => b.y - a.y).map((l) => {
    last = Math.min(l.y, last - gap);
    return { ...l, label: last };
  });
}
