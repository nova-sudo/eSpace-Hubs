/**
 * The `deliverables` part of a view: one block for each goal a report handed
 * something in for. The block only says whose goal it is; the page reads the
 * files itself, as the manager's own page does. Pure.
 */

import type { User } from "../../db/types.js";
import type { GoalDeliverables } from "../manager/deliverables-data.js";
import type { Delivery } from "../manager/deliverables.js";
import type { FilledPart } from "./run.js";

export interface DeliveredBlock {
  type: "deliverables";
  userId: string;
  goalId: string;
  goalTitle: string;
}

/** Enough for a year of weeks. */
const MAX_LINES = 60;
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

const files = (list: Delivery["files"]) => list.map((f) => `${f.name} (file ${f.id})`).join(", ");

function line(p: Delivery): string {
  const state = p.state === "delivered" ? (p.late ? "late" : "handed in") : p.state === "open" ? "not due yet" : p.state === "started" ? "not finished" : "missing";
  const what = p.files.length ? files(p.files) : p.summary ? cut(p.summary, 160) : null;
  return `- ${[p.label, p.title].filter(Boolean).join(" ") || p.start}, due ${p.dueOn}: ${state}${what ? `. ${what}` : ""}`;
}

function wordsOf({ goal, counts, periods, otherFiles }: GoalDeliverables): string {
  const lines = periods.slice(0, MAX_LINES).map(line);
  if (periods.length > MAX_LINES) lines.push(`- and ${periods.length - MAX_LINES} earlier`);
  if (otherFiles.length) lines.push(`- Files without a period: ${files(otherFiles)}`);
  return `${goal.title} (goal ${goal.id}): ${counts.delivered} handed in, ${counts.files} files, ${counts.late} late, ${counts.missing} missing.\n${lines.join("\n")}`;
}

export function deliveredWork(report: Pick<User, "_id" | "displayName">, goals: GoalDeliverables[]): FilledPart | string {
  const some = goals.filter((g) => g.counts.delivered + g.counts.started + g.counts.files > 0);
  if (some.length === 0) return `${report.displayName} hasn't handed in anything for ${goals.length === 1 ? "this goal" : "any goal"}.`;
  // The goal with the most files leads.
  some.sort((a, b) => b.counts.files - a.counts.files);
  const userId = report._id.toHexString();
  const none = goals.length - some.length;
  return {
    blocks: some.map(({ goal }): DeliveredBlock => ({ type: "deliverables", userId, goalId: goal.id, goalTitle: goal.title })),
    words: [
      `What ${report.displayName} handed in. The user sees every file with a preview and opens it with one press, so don't list them again.`,
      ...some.map(wordsOf),
      ...(none > 0 ? [`Nothing handed in for ${none} other ${none === 1 ? "goal" : "goals"}.`] : []),
    ].join("\n"),
  };
}
