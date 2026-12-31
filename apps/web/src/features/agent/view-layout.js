/**
 * Where the parts of a composed view stand: six columns, whole rows. The
 * agent says how wide a part should be; this keeps the rows full and gives a
 * dense part the room it needs. Pure.
 */

const SPAN = { full: 6, two_thirds: 4, half: 3, third: 2 };
const COLUMNS = 6;
/** These can't be read in a third or a half. */
const DENSE = new Set(["goal_board", "goal_year", "board", "team_grid", "deliverables"]);

const spanOf = (b) => Math.max(SPAN[b.width] ?? COLUMNS, DENSE.has(b.type) ? 4 : 0);

/** The columns each part takes. A row that isn't full gives the rest to its widest part. */
export function spans(blocks) {
  const out = [];
  let row = [];
  const close = () => {
    const left = COLUMNS - row.reduce((n, i) => n + out[i], 0);
    if (row.length && left > 0) {
      // Parts of one width share what is left; it only happens to two thirds.
      if (row.length === 2 && out[row[0]] === out[row[1]]) row.forEach((i) => (out[i] = COLUMNS / 2));
      else out[row.reduce((a, b) => (out[b] > out[a] ? b : a))] += left;
    }
    row = [];
  };
  blocks.forEach((b, i) => {
    const span = spanOf(b);
    if (row.reduce((n, j) => n + out[j], 0) + span > COLUMNS) close();
    out[i] = span;
    row.push(i);
  });
  close();
  return out;
}

/** Whether a view is more than one plain card: laid out side by side, or made of parts that bring their own. */
const OWN_CARDS = new Set(["board", "goal_board", "goal_year", "goal_weights", "review_waits", "team_grid", "deliverables", "callout", "card"]);
export const isLaidOut = (blocks) => blocks.some((b) => OWN_CARDS.has(b.type) || (b.width && b.width !== "full"));
