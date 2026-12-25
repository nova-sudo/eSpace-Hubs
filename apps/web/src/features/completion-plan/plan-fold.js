/**
 * The plan's timeline folded around what the agent's answer is about: which
 * actions that is, which rows give way, and what a fold says about them.
 * It never changes the rows or their order. Pure.
 */

import { spanLabel } from "./plan-timeline";

/**
 * The actions the answer is about: the ones it names, and what is left to do
 * for the goals in focus. A trend, or a move brought along by "Open in Plan",
 * is no reason to fold the plan.
 */
export function namedActions(goals, { focus, actions, pieces }) {
  const open = goals.filter((g) => focus.includes(g.goalId)).flatMap((g) => g.actions.filter((a) => !a.done).map((a) => a.id));
  return new Set([...actions, ...pieces.filter((p) => p.kind === "plan_action").map((p) => p.actionId), ...open]);
}

const hasNamed = (row, named) => row.actions.some((a) => named.has(a.id));

/** Only near what the answer is about: in a row that was kept, but not named. */
export const besideNamed = (entry, id, named) => Boolean(entry.kept) && !named.has(id);

/** "3 more actions, 1 late · Nov 12 – 13" */
function foldLine(actions, late, today) {
  const n = actions.length;
  const what = actions.every((a) => a.done) ? `${n} done` : `${n} more ${n === 1 ? "action" : "actions"}`;
  const days = actions.flatMap((a) => (a.due ? [a.due] : [])).sort();
  const when = [days.length < n ? "No date" : null, days.length ? spanLabel(days[0], days.at(-1), today) : null];
  return `${what}${late ? `, ${late} late` : ""} · ${when.filter(Boolean).join(", ")}`;
}

/**
 * What to draw, top to bottom: `{ kind: "row", key, row, kept }`, and in place
 * of each run of rows with nothing named in them, `{ kind: "fold", key,
 * rowKeys, open, count, line, late, past }`, followed by its rows (`kept: false`)
 * when open. `opened` holds the keys of rows the person opened. Today and the
 * day a move left always stay, and so does everything when nothing named is
 * on screen.
 */
export function foldRows(rows, named, opened, today) {
  const asRow = (kept) => (row) => ({ kind: "row", key: row.key, row, kept });
  if (!rows.some((r) => hasNamed(r, named))) return rows.map(asRow(false));
  const out = [];
  let run = [];
  const close = () => {
    const actions = run.flatMap((r) => r.actions);
    if (actions.length === 0) out.push(...run.map(asRow(true)));
    else {
      const rowKeys = run.map((r) => r.key);
      const open = rowKeys.some((k) => opened.has(k));
      const late = run.reduce((n, r) => n + r.late, 0);
      out.push({ kind: "fold", key: `fold:${rowKeys[0]}`, rowKeys, open, count: actions.length, line: foldLine(actions, late, today), late, past: run.at(-1).kind === "past" });
      if (open) out.push(...run.map(asRow(false)));
    }
    run = [];
  };
  for (const row of rows) {
    if (row.kind === "today" || row.ghost || hasNamed(row, named)) {
      close();
      out.push(asRow(true)(row));
    } else run.push(row);
  }
  close();
  return out;
}

/**
 * Where the page goes for a new answer: "move", "answer" (what stands above
 * the timeline), an action's id, or null. `known` holds the keys of pieces that
 * were already there: a form kept from an earlier question is not the answer.
 */
export function answerTarget({ move, focus, pieces, known = new Set(), named, rows }) {
  if (move) return "move";
  const above = pieces.filter((p) => p.kind !== "plan_action");
  if (above.some((p) => !known.has(p.key)) || (focus.length > 0 && above.length === 0)) return "answer";
  return rows.flatMap((r) => r.actions).find((a) => named.has(a.id))?.id ?? (focus.length > 0 ? "answer" : null);
}
