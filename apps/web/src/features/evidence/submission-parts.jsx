"use client";

/** Small pieces the goal columns and the period detail share. Presentation only. */

import { Badge } from "@/components/ui";
import { fullDate, shortDate } from "@/lib/date";
import { TIMING } from "./submissions-model";

const STATE_BADGE = {
  missing: { tone: "peach", label: "Nothing submitted" },
  open: { tone: "sky", label: "Open now" },
  settled: { tone: "neutral", label: "Nothing to report" },
  before: { tone: "neutral", label: "Before this tracker" },
  upcoming: { tone: "neutral", label: "Upcoming" },
};

/** `short` is for a row, where the badge sits beside a title. */
export function PeriodBadge({ period, short = false }) {
  const t = period.submission?.timing;
  if (t === TIMING.IN_TIME) return <Badge tone="mint">On time</Badge>;
  if (t === TIMING.LATE) return <Badge tone="lemon">Sent late</Badge>;
  if (t === TIMING.UNKNOWN) {
    return <Badge title="This entry was saved before send times were recorded.">{short ? "No send time" : "Send time not recorded"}</Badge>;
  }
  if (period.submission) return <Badge tone="mint">Sent {shortDate(period.submission.submittedAt)}</Badge>;
  const b = STATE_BADGE[period.state] ?? STATE_BADGE.open;
  return <Badge tone={b.tone}>{short && period.state === "missing" ? "Missing" : b.label}</Badge>;
}

/** The last instant that still counts, as a day: the deadline itself is the midnight after. */
export const dueDay = (deadline) => shortDate(new Date(deadline - 1).toISOString());

/** When it was sent and how that compares with the day it was due. */
export function timingLine(period) {
  const s = period.submission;
  if (!s) {
    if (period.state === "settled") return "You marked this period as nothing to report.";
    if (period.state === "open") return `Nothing submitted yet${period.deadline ? `, due ${dueDay(period.deadline)}` : ""}.`;
    if (period.state === "missing") return `Nothing was submitted for this period. It was due ${dueDay(period.deadline)}.`;
    return "Nothing was submitted for this period.";
  }
  if (s.submittedAt == null) return "This was saved before send times were recorded.";
  const sent = `Sent ${fullDate(new Date(s.submittedAt).toISOString())}`;
  if (s.timing === TIMING.IN_TIME) return `${sent}, inside its period (due ${dueDay(period.deadline)}).`;
  if (s.timing === TIMING.LATE) {
    const days = Math.max(1, Math.ceil((s.submittedAt - period.deadline) / 86_400_000));
    return `${sent}, ${days} day${days === 1 ? "" : "s"} after it was due (${dueDay(period.deadline)}).`;
  }
  return `${sent}.`;
}
