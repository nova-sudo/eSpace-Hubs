/**
 * Where a number that adds up lands if the person keeps a pace, and the pace
 * a level takes. Used by the agent (in words) and by the slider on the page,
 * so both say the same. Pure.
 */

const DAY_MS = 86_400_000;
export const PACE_DAYS = Object.freeze({ week: 7, month: 365.25 / 12 });

const round = (n) => Math.round(n * 10) / 10;

/** How many weeks or months are left, never less than none. */
export const pacesLeft = ({ now, end, every }) => Math.max(0, (end - now) / DAY_MS / PACE_DAYS[every]);

/** The total on the last day at `per` a week or month. */
export const landsAt = ({ have, per, now, end, every }) => round(have + per * pacesLeft({ now, end, every }));

/** What it takes a week or month to reach `need` by the end: 0 when it is there, null when no time is left. */
export function paceNeeded({ have, need, now, end, every }) {
  if (need <= have) return 0;
  const left = pacesLeft({ now, end, every });
  // Rounded up: a pace that falls just short of the level would be a lie.
  return left > 0 ? Math.ceil(((need - have) / left) * 10) / 10 : null;
}

/** What they did so far, a week or month. */
export function paceSoFar({ have, start, now, every }) {
  const gone = (now - start) / DAY_MS / PACE_DAYS[every];
  return gone > 0 ? round(have / gone) : 0;
}

/**
 * The best level a total reaches, or null. `levels` go from the easiest to
 * the hardest: `{ name, value }`. With a limit, less is better.
 */
export function levelReached(total, levels, limit = false) {
  return levels.filter((l) => (limit ? total <= l.value : total >= l.value)).at(-1) ?? null;
}
