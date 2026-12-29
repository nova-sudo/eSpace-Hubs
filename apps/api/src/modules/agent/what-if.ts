/**
 * "If I log 2 a week, where do I end up?" For a number that adds up over a
 * stretch, and for a budget that is used up. The maths is shared with the
 * slider on the page (shared goal-specs/what-if.js). Pure.
 */

import { landsAt, levelReached, paceNeeded, paceSoFar, pacesLeft, type PaceEvery } from "@espace-devhub/shared/goal-specs";
import type { RawEntry } from "../mcp/data.js";
import { TIER_LABEL, TIER_ORDER, tierNumber } from "../mcp/analysis.js";
import { isLimit, logged, measured, numericTarget, withUnit, type Fact } from "../mcp/standing.js";
import { weekStart, type SavedReadings } from "../mcp/timeline.js";

const DAY = 86_400_000;
const MAX_HISTORY = 60;

export interface WhatIfBlock {
  type: "what_if";
  goalId: string;
  goal: string;
  unit: string;
  have: number;
  start: number;
  now: number;
  end: number;
  every: PaceEvery;
  /** So far, a week or month. */
  pace: number;
  /** Where the slider starts, and how far it goes. */
  per: number;
  most: number;
  /** Less is better. */
  limit: boolean;
  /** Easiest first. */
  levels: Array<{ name: string; value: number; per: number | null }>;
  /** The total as it grew, oldest first. */
  history: Array<{ at: number; value: number }>;
}

const DOESNT_ADD: Record<string, string> = {
  SCALE: "a rating", BEFORE_AFTER: "a measurement", FREE_TEXT: "written notes", MILESTONE: "a checklist", RECURRING_MILESTONE: "a checklist",
  COMPOSED: "a plan with periods", SCORECARD: "a scorecard of several parts",
};
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function whatIf({ goalId, title, spec, entries, saved, dueDate, now, per: asked }: {
  goalId: string; title: string; spec: Record<string, unknown> | null; entries: RawEntry[]; saved: SavedReadings | null;
  dueDate: string | null; now: number; per?: number;
}): { block: WhatIfBlock; words: string } | string {
  if (!spec) return `${title} has no tracker yet, so there is no number to project.`;
  const target = numericTarget(spec);
  if (!target) return `${title} has no target number to reach, so there is nothing to project.`;
  const last = saved?.weeks.at(-1);
  // Nothing logged is a start too: it stands at zero.
  const zero: RawEntry = { id: "", ts: now, value: spec.widget === "INCIDENT_LOG" ? { severity: "P3", downtime: 0 } : 0, note: null, source: "manual" };
  const counted = entries.length === 0 && (spec.widget === "COUNTER" || spec.widget === "INCIDENT_LOG") ? [zero] : entries;
  const fact: Fact | null = saved ? (last ? measured(spec, last, now) : null) : logged(spec, counted, dueDate, now);
  if (saved && !last) return `${title}: no saved week has a number yet.`;
  const why = DOESNT_ADD[String(spec.widget)] ?? "a rate or an average";
  if (!fact) return entries.length === 0 && !saved ? `${title}: nothing is logged yet, so there is no pace to go on.` : `${title} is ${why}: it doesn't add up to a total, so a pace can't be projected.`;
  if (fact.days) return `${title} counts only the last ${fact.days} days, so it has no end to project to.`;
  const year = new Date(now).getUTCFullYear();
  const due = dueDate ? Date.parse(dueDate) + DAY : NaN;
  const budget = fact.budget === true;
  const start = fact.start ?? (budget ? Date.UTC(year, 0, 1) : undefined);
  const end = fact.end ?? (budget ? (Number.isFinite(due) ? due : Date.UTC(year + 1, 0, 1)) : undefined);
  if (start === undefined || end === undefined) return `${title} is ${why}: it doesn't add up to a total, so a pace can't be projected.`;
  if (end - now < DAY) return `${title}: its time is over, at ${withUnit(fact.have, fact.unit)}.`;

  const limit = isLimit(target.op);
  const levels = TIER_ORDER.flatMap((tier) => {
    const value = tier === "not_achieved" ? null : tierNumber(spec, tier);
    return value === null ? [] : [{ name: TIER_LABEL[tier], value }];
  });
  // A tracker whose target isn't its first level.
  if (!levels.some((l) => l.value === target.value)) levels.push({ name: limit ? "Limit" : "Target", value: target.value });
  levels.sort((a, b) => (limit ? b.value - a.value : a.value - b.value));
  const every: PaceEvery = pacesLeft({ now, end, every: "week" }) > 16 ? "month" : "week";
  const have = fact.have;
  const pace = paceSoFar({ have, start, now: Math.max(now, start + DAY), every });
  const need = levels.map((l) => (limit ? null : paceNeeded({ have, need: l.value, now, end, every })));
  const top = Math.max(pace * 2, ...need.map((n) => (n ?? 0) * 1.25), limit ? (target.value - have) / Math.max(0.25, pacesLeft({ now, end, every })) * 2 : 0, 1);
  const most = Math.ceil(top >= 20 ? top / 5 : top) * (top >= 20 ? 5 : 1);
  const per = Math.min(most, Math.max(0, asked ?? pace));

  const inTime = saved
    ? saved.weeks.flatMap((w) => {
        const at = (weekStart(w.week) ?? 0) + 6 * DAY;
        return at >= start && at <= now + 6 * DAY ? [{ at: Math.min(at, now), value: w.value }] : [];
      })
    : [...new Map(entries.filter((e) => e.ts >= start && e.ts <= now).sort((a, b) => a.ts - b.ts).map((e) => [day(e.ts), e.ts])).values()]
        .slice(-MAX_HISTORY)
        .flatMap((at) => {
          const value = logged(spec, entries.filter((e) => e.ts <= at), dueDate, now)?.have;
          return value === undefined || !Number.isFinite(value) ? [] : [{ at, value }];
        });
  const block: WhatIfBlock = {
    type: "what_if", goalId, goal: title, unit: fact.unit, have, start, now, end, every, pace, per, most, limit,
    levels: levels.map((l, i) => ({ ...l, per: need[i]! })), history: inTime,
  };
  const at = (p: number) => {
    const total = landsAt({ have, per: p, now, end, every });
    const reached = levelReached(total, levels, limit);
    return `at ${p} a ${every} it ends at ${withUnit(total, fact.unit)}: ${reached ? reached.name : limit ? "over the limit" : `below ${levels[0]!.name}`}`;
  };
  const words = [
    `${title}: ${withUnit(have, fact.unit)} now, until ${day(end - DAY)}. So far ${pace} a ${every}; ${at(pace)}.`,
    ...(asked !== undefined && asked !== pace ? [`${at(per).replace(/^at/, "At")}.`] : []),
    ...levels.map((l, i) => (limit ? `${l.name} is ${withUnit(l.value, fact.unit)} or less.`
      : need[i] === 0 ? `${l.name} (${withUnit(l.value, fact.unit)}) is reached already.`
      : need[i] === null ? `${l.name} can't be reached any more.`
      : `${l.name} (${withUnit(l.value, fact.unit)}) takes ${need[i]} a ${every} from now on.`)),
    "The user can move the pace with a slider and sees where it ends.",
  ];
  return { block, words: words.join("\n") };
}
