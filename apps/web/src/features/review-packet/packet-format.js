/**
 * How a packet's payload reads, whichever version froze it. Packets frozen
 * earlier carry ">= 60 / quarterly" and bare timestamps; the facts are kept,
 * only their spelling is tidied. Pure.
 */

import { perPeriod, thisPeriodText } from "./target-text";

const ISO_STAMP = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const OPS = [
  [/>=/g, "≥"],
  [/<=/g, "≤"],
  [/==/g, "="],
];

export const isTimestamp = (text) => typeof text === "string" && ISO_STAMP.test(text.trim());

function tidyTarget(target) {
  if (typeof target !== "string") return target;
  const plain = OPS.reduce((s, [from, to]) => s.replace(from, to), target);
  return plain.replace(/ \/ ([a-z]+)$/, (all, period) => (perPeriod(period) ? ` ${perPeriod(period)}` : all));
}

/** "Σ 275 minutes / quarterly" → "275 minutes this quarter"; "Σ 4 sessions" → "4 sessions in total". */
function tidyReading(reading) {
  if (typeof reading !== "string") return reading;
  const timed = reading.replace(/ \/ ([a-z]+)$/, (all, period) => (thisPeriodText(period) ? ` ${thisPeriodText(period)}` : all));
  return timed === reading ? reading.replace(/Σ ([^·/]*[^·/\s])/, "$1 in total") : timed.replace("Σ ", "");
}

/** An entry whose whole text is its date says so in words, under that date. */
const tidyEvidence = (e) => (isTimestamp(e.text) ? { ...e, at: e.text.trim(), text: "Date logged" } : e);

export function readPayload(payload) {
  if (!payload) return payload;
  return {
    ...payload,
    summary: payload.summary ?? null,
    starred: payload.starred ?? [],
    untracked: payload.untracked ?? [],
    objectives: (payload.objectives ?? []).map((o) => ({
      ...o,
      reading: tidyReading(o.reading),
      goals: (o.goals ?? []).map((g) => ({
        ...g,
        target: tidyTarget(g.target),
        reading: tidyReading(g.reading),
        windows: g.windows ?? [],
        evidence: (g.evidence ?? []).map(tidyEvidence),
      })),
    })),
  };
}

/** "Dec 3" (with the year when asked). Empty for a missing date. */
export function dayLabel(at, withYear = false) {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return String(at).slice(0, 10);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });
}

/** The tier a reader sees: the manager's grade outranks the AI's. */
export const displayedTier = (goal) => goal?.managerVerdict?.tier || goal?.verdict?.tier || null;

export const packetGoals = (payload) => (payload?.objectives ?? []).flatMap((o) => o.goals ?? []);

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "2 objectives · 5 goals": the objectives that hold goals. */
export function goalCountLine(payload) {
  const holding = (payload?.objectives ?? []).filter((o) => o.goals?.length).length;
  return `${count(holding, "objective")} · ${count(packetGoals(payload).length, "goal")}`;
}

/** The document's title line, never "— —" when a piece is missing. */
export function documentTitle(name, level) {
  const who = typeof name === "string" ? name.trim() : "";
  const lvl = typeof level === "string" ? level.trim() : "";
  if (who) return `${who} — ${lvl || "Performance review"}`;
  return lvl ? `Performance review — ${lvl}` : "Performance review";
}
