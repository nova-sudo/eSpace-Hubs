/**
 * The goals under an objective in the order Home shows them: what needs the
 * person first, and goals that measure themselves put away in one card. Pure.
 */

import { GOAL_STATUS, SEVERITY } from "@espace-devhub/shared/goal-specs";

/** Worst first, except that a goal that measures itself comes last. */
const ORDER = [...SEVERITY.filter((s) => s !== GOAL_STATUS.AUTO), GOAL_STATUS.AUTO];

/** Its number misses its target: the same rule as goal-inputs `objectiveBadge`, which counts these. */
export const isShortOfTarget = (status) => ["peach", "lemon"].includes(status.target?.tone);

const rank = ({ status, invalidSpec }) => (invalidSpec ? -1 : ORDER.indexOf(status.status) + (isShortOfTarget(status) ? 0 : 0.5));

/** One on its own takes no more room than the card that would hold it. */
const FOLD_FROM = 2;

export const foldId = (objectiveId) => `auto:${objectiveId}`;

/**
 * An objective's cards: `{ kind: "goal", id, item }`, and after them one
 * `{ kind: "auto", id, items, open }` for its auto-tracked goals, followed by
 * those goals while it is open. One graded Not achieved is Behind, not
 * auto-tracked, so it never disappears in there.
 */
export function objectiveCards(row, isOpen) {
  const items = [...row.l2s].sort((a, b) => rank(a) - rank(b));
  const card = (item) => ({ kind: "goal", id: item.goal.id, item });
  const auto = items.filter((x) => !x.invalidSpec && x.status.status === GOAL_STATUS.AUTO);
  if (auto.length < FOLD_FROM) return items.map(card);
  const open = isOpen(row.l1.id);
  return [
    ...items.filter((x) => !auto.includes(x)).map(card),
    { kind: "auto", id: foldId(row.l1.id), items: auto, open },
    ...(open ? auto.map(card) : []),
  ];
}
