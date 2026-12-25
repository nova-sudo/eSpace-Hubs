/**
 * A goal's target in words people read. Shared by the document (preview, PDF, .md), the packet templates and
 * the Evidence page. Pure.
 */

import { opLabel } from "@/lib/fmt";

const PERIOD = {
  daily: "day",
  day: "day",
  weekly: "week",
  week: "week",
  biweekly: "two weeks",
  monthly: "month",
  month: "month",
  quarterly: "quarter",
  quarter: "quarter",
  yearly: "year",
  annual: "year",
  year: "year",
};

/** "quarterly" → "per quarter". Empty for a cadence with no period. */
export function perPeriod(cadence) {
  return PERIOD[cadence] ? `per ${PERIOD[cadence]}` : "";
}

/** "quarterly" → "this quarter". Empty for a cadence with no period. */
export function thisPeriodText(cadence) {
  const p = PERIOD[cadence];
  if (!p) return "";
  return p === "two weeks" ? "in these two weeks" : p === "day" ? "today" : `this ${p}`;
}

/** "≥ 6 sessions per quarter", or null when the tracker names no number. */
export function targetText(spec) {
  const target = spec?.manual?.target || spec?.source?.target || spec?.target;
  if (!target || typeof target !== "object" || target.value == null) return null;
  return [
    target.op ? opLabel(target.op) : null,
    target.value,
    spec?.manual?.unit,
    perPeriod(spec?.manual?.cadence) || perPeriod(target.period),
  ]
    .filter((part) => part != null && part !== "")
    .join(" ");
}
