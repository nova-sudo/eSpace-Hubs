/**
 * The four goal results as a short plain-text report, for apps that can't
 * show cards (Claude Code in a terminal). Plain characters and short lines,
 * at most about 25 of them. Pure: it reads the same results the cards do.
 */

import { SEVERITY } from "@espace-devhub/shared/goal-specs";
import { TIER_LABEL } from "./analysis.js";
import { withUnit } from "./standing.js";
import type { PeriodCounts, Reading } from "./timeline.js";
import type { ActionGroup, GoalDetailView, TierView, goalHealthView, goalListView, whatsNext } from "./views.js";

type HealthView = ReturnType<typeof goalHealthView>;
type HealthGoal = HealthView["objectives"][number]["goals"][number];
type ListView = ReturnType<typeof goalListView>;

const MAX_LINES = 25;
const MAX_PERIODS = 10;
const MAX_SUBMISSIONS = 5;
const MAX_WEEKS = 13;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const sentence = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(". ").concat(".");

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const FULL_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fullDate = (iso: string) => FULL_DATE.format(new Date(`${iso}T00:00:00Z`));

/** "8 to 14 Nov", or "29 Oct to 4 Nov" across two months. */
function range(start: string, end: string): string {
  const [a, b] = [start, end].map((d) => DATE.format(new Date(`${d}T00:00:00Z`))) as [string, string];
  if (a === b) return a;
  return start.slice(0, 7) === end.slice(0, 7) ? `${a.split(" ")[0]} to ${b}` : `${a} to ${b}`;
}

const tierName = (tier: string) => (TIER_LABEL as Record<string, string>)[tier] ?? tier;
const gradeOf = (tier: TierView | null) => (tier ? tierName(tier.tier) : "No grade yet");
const readingOf = (r: Reading) => `${r.text} (${r.asOf})`;

const daysText = (days: number) =>
  days === 0 ? "Ends today" : days > 0 ? `${plural(days, "day")} left` : `Ended ${plural(-days, "day")} ago`;

const figures = (c: PeriodCounts) =>
  `Logged ${c.logged}/${c.total}. Missing ${c.missing}. Still to come ${c.upcoming}.`;

/** Lines that fit, then how many `things` were left out. */
function capped(lines: string[], room: number, things: string): string[] {
  if (lines.length <= room) return lines;
  return [...lines.slice(0, room - 1), `and ${lines.length - room + 1} more ${things}`];
}

const rank = (status: string) => {
  const i = (SEVERITY as readonly string[]).indexOf(status);
  return i < 0 ? SEVERITY.length : i;
};

function healthLine(g: HealthGoal): string {
  const { counts } = g;
  return `${g.title}: ${sentence(
    g.reading && readingOf(g.reading),
    counts && counts.total > 0 && `${counts.logged}/${counts.total} logged${counts.missing ? `, ${counts.missing} missing` : ""}`,
    g.statusLabel,
    g.target?.text.replace(/\.$/, ""),
    gradeOf(g.tier),
  )}`;
}

export function healthText({ timeline: t, objectives }: HealthView): string {
  const goals = objectives.flatMap((o) => o.goals).sort((a, b) => rank(a.status) - rank(b.status));
  if (goals.length === 0) return "No goals yet.";
  const setup = goals.filter((g) => g.status === "needs-setup" || g.status === "unclassified").length;
  const headline = t.counts.missing > 0 ? `${plural(t.counts.missing, t.word)} missing`
    : setup > 0 ? `${setup} ${setup === 1 ? "goal needs" : "goals need"} setup`
    : "Nothing missing";
  const left = t.daysLeft === null ? null
    : t.sharedDue ? daysText(t.daysLeft)
    : t.daysLeft < 0 ? "Every goal has ended"
    : `Next goal ends ${t.daysLeft === 0 ? "today" : `in ${plural(t.daysLeft, "day")}`}`;
  const { ai, manager } = t.gradedBy;
  const by = ai && manager ? `, ${ai} by AI and ${manager} by your manager` : ai ? ", by AI" : manager ? ", by your manager" : "";
  const graded = `Graded ${goals.filter((g) => g.tier).length}/${goals.length}${by}.`;
  return [
    sentence(headline, left),
    t.counts.total > 0 ? `${figures(t.counts)} ${graded}` : graded,
    "",
    ...capped(goals.map(healthLine), MAX_LINES - 3, "goals"),
  ].join("\n");
}

export function goalsText({ objectives, sharedGoals }: ListView): string {
  const all = [...objectives.flatMap((o) => o.goals), ...sharedGoals];
  if (all.length === 0) return "No goals yet.";
  const due = all[0]!.dueDate;
  const sharedDue = Boolean(due) && all.every((g) => g.dueDate === due);
  const line = (g: (typeof all)[number]) => `- ${g.title}: ${sentence(
    g.statusLabel,
    g.tier ? `${gradeOf(g.tier)}, by ${g.tier.source === "ai" ? "AI" : "your manager"}` : gradeOf(null),
    !sharedDue && g.dueDate && `Due ${fullDate(g.dueDate)}`,
  )}`;
  const groups = [
    ...objectives.map((o) => ({ title: o.weightage > 0 ? `${o.title} (${o.weightage}%)` : o.title, goals: o.goals })),
    { title: "Shared by your manager", goals: sharedGoals },
  ].filter((g) => g.goals.length > 0);
  const lines = groups.flatMap((g) => ["", g.title, ...g.goals.map(line)]);
  // Counted in goals, since the lines also hold titles and gaps.
  let shown = lines;
  if (lines.length > MAX_LINES - 1) {
    shown = lines.slice(0, MAX_LINES - 2);
    shown.push(`and ${all.length - shown.filter((l) => l.startsWith("- ")).length} more goals`);
  }
  return [`${plural(all.length, "goal")}${sharedDue ? `, all due ${fullDate(due)}` : ""}.`, ...shown].join("\n");
}

const NEXT: Record<string, string> = { not_achieved: "achieved", achieved: "over_achieved", over_achieved: "role_model" };

/** "- W48 Sprint trial (22 to 28 Nov): Finished. Solo trial on one feature". */
function submissionLine(s: GoalDetailView["submissions"]["list"][number]): string {
  const dates = range(s.start, s.end);
  // A plan often numbers its own weeks, so a second week number would only confuse.
  const name = [!/^W\d/.test(s.title ?? "") && s.label, s.title].filter(Boolean).join(" ");
  const said = [
    s.done === null ? null : s.done ? "Finished." : "Not finished.",
    s.total !== null && `${withUnit(s.total, s.unit ?? "")}${s.summary ? "." : ""}`,
    s.summary?.replace(/\s+/g, " "),
  ].filter(Boolean).join(" ");
  return `- ${name ? `${name} (${dates})` : dates}${said ? `: ${said}` : ""}`;
}

const MAX_CLAIMS = 5;
const CLAIM_SAYS = { pending: "Waiting for your manager to confirm", confirmed: "Your manager confirmed", declined: "Your manager didn't confirm" } as const;

export function goalText(d: GoalDetailView): string {
  const t = d.timeline;
  const grade = d.manager ?? d.ai;
  const why = d.manager ? d.manager.note : d.ai?.reasoning;
  const next = grade ? NEXT[grade.tier] : "achieved";
  const takes = d.spec?.tiers?.find((x) => x.key === next)?.criterion?.trim();
  const missing = (t.periods ?? []).filter((p) => p.state === "owed").map((p) => `${p.label} (${range(p.start, p.end)})`);
  const more = missing.length - MAX_PERIODS;
  const { list, earlier } = d.submissions;
  const older = Math.max(0, list.length - MAX_SUBMISSIONS) + earlier;
  return [
    d.goal.title,
    grade
      ? `${tierName(grade.tier)}, graded by ${d.manager ? d.manager.gradedByName || "your manager" : "AI"}.${why ? ` ${why}` : ""}`
      : "No grade yet.",
    !d.spec && "No tracker yet.",
    t.delegated && "Someone else judges this goal.",
    next && takes && `Next, ${tierName(next)}: ${takes}`,
    t.automatic && (t.reading ? `Measured automatically: ${readingOf(t.reading)}.` : "Measured automatically."),
    d.howToLog.needs.length > 0 && `Still needed from you: ${d.howToLog.needs.map((n) => n.text).join(". ")}.`,
    d.howToLog.parts.length > 0 && `Logged by hand: ${d.howToLog.parts.map((p) => p.label).join(", ")}.`,
    ...d.claims.slice(0, MAX_CLAIMS).map((c) => `${CLAIM_SAYS[c.status]}: ${c.subjectLabel}. ${c.text}${c.decision?.note ? ` They said: ${c.decision.note}` : ""}`),
    t.saved?.note,
    t.saved && t.saved.weeks.length > 1 && `By week: ${t.saved.weeks.slice(-MAX_WEEKS).map((w) => `${w.week.split("-")[0]} ${w.text}`).join(", ")}.`,
    t.target?.text,
    t.counts && t.counts.total > 0 && figures(t.counts),
    missing.length > 0 && `Missing: ${missing.slice(0, MAX_PERIODS).join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
    t.dueDate && (t.daysLeft !== null && t.daysLeft < 0
      ? `Ended ${fullDate(t.dueDate)}.`
      : `Ends ${fullDate(t.dueDate)}.${t.daysLeft === null ? "" : ` ${daysText(t.daysLeft)}.`}`),
    list.length > 0 && ["Latest submissions:", ...list.slice(0, MAX_SUBMISSIONS).map(submissionLine)].join("\n"),
    list.length > 0 && older > 0 && `and ${older} earlier`,
  ].filter(Boolean).join("\n");
}

const GROUPS: ReadonlyArray<[ActionGroup, string]> = [["plan", "In your plan"], ["overdue", "Overdue"], ["due_soon", "Due soon"], ["other", "Other"]];

/** "- Write the runbook, for Restore environments: Late by 3 days." */
const nextLine = (a: ReturnType<typeof whatsNext>["actions"][number]) => {
  const what = a.actionTitle ? [a.actionTitle, a.goalTitle && `for ${a.goalTitle}`].filter(Boolean).join(", ") : a.goalTitle;
  return `- ${what ? `${what}: ` : ""}${a.message}`;
};

export function nextText({ actions, groups, more, plan }: ReturnType<typeof whatsNext>): string {
  if (actions.length === 0) return "You're all caught up.";
  const late = groups.overdue + (plan?.late ?? 0);
  const headline = late > 0 ? `${late} overdue.` : groups.due_soon > 0 ? `${groups.due_soon} due soon.` : "What's next";
  const lines = GROUPS.flatMap(([id, title]) => {
    const items = actions.filter((a) => a.group === id);
    return items.length === 0 ? [] : ["", title, ...items.map(nextLine)];
  });
  return [headline, ...lines, ...(more > 0 ? ["", `and ${more} more`] : [])].join("\n");
}
