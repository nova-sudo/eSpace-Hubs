/** One goal in depth, shown by the goal card and opened in place from every list of goals. */

import type { GoalDetail } from "../../src/modules/mcp/data.js";
import type { GoalDetailView } from "../../src/modules/mcp/views.js";
import { useState } from "preact/hooks";
import { ToolView, useCard } from "../lib/card.js";
import { TIERS, TierBadge, useDates, type Tier } from "../lib/goals.js";
import { can } from "../lib/host.js";
import { PeriodGrid, TierSteps, TimelineBar, daysLeftText } from "../lib/timeline.js";
import { Badge, Button, Card, Footer, Header, Message, Meter, Row, Rows, Section, Stat, Stats, type Tone } from "../lib/ui.js";
import { GoalForms } from "./form.js";
import { Submissions } from "./submissions.js";

/** A chat reopened from before the timeline or the submissions existed replays a result without them. */
export type GoalData = Omit<GoalDetail, "entries" | "evidence"> & Partial<Pick<GoalDetail, "entries">> &
  Partial<Pick<GoalDetailView, "timeline" | "howToLog" | "submissions" | "claims">>;
type Timeline = GoalDetailView["timeline"];

/** Which period to log on: a plan's own, or a day inside it for a reading. */
interface LogTarget {
  name: string;
  period?: string;
  date?: string;
}

/** The button a goal needs most: set up its tracker, or log on it. */
export function GoalActions({ goal, hasTracker, size, kind, target }: {
  goal: { id: string; title: string };
  hasTracker: boolean;
  size?: "sm";
  kind?: "primary" | "secondary";
  /** The period to log on, when it isn't today's. */
  target?: LogTarget;
}) {
  const { canWrite, cover, refresh } = useCard();
  if (!canWrite || !can.callTools()) return null;
  const text = hasTracker ? "Log" : "Set up";
  return (
    <Button kind={kind} size={size} label={`${text}${target ? ` ${target.name}` : ""}: ${goal.title}`}
      onClick={() => cover(
        <GoalFormCard goal={goal} hasTracker={hasTracker} target={target} onBack={(saved) => {
          cover(null);
          if (saved) void refresh().catch(() => {});
        }} />,
      )}>
      {text}
    </Button>
  );
}

/** A goal's log or tracker setup form as a card of its own, with Back. */
function GoalFormCard({ goal, hasTracker, target, onBack }: {
  goal: { id: string; title: string };
  hasTracker: boolean;
  target?: LogTarget;
  onBack: (saved: boolean) => void;
}) {
  const [saved, setSaved] = useState(false);
  const done = () => setSaved(true);
  return (
    <Card>
      <Header title={goal.title} sub={hasTracker ? (target ? `Log ${target.name}` : "Log progress") : "Set up a tracker"} onBack={() => onBack(saved)} />
      <GoalForms goalId={goal.id} tool={hasTracker ? "open_check_in" : "open_tracker_setup"} period={target?.period} date={target?.date} onSaved={done} />
    </Card>
  );
}

export function GoalView({ goalId, onBack }: { goalId: string; onBack: () => void }) {
  const { at } = useCard();
  // Keyed by the card's age, so a save followed by refresh() refetches the goal too.
  return (
    <Card>
      <ToolView<GoalData> key={at} tool="get_goal" args={{ goal_id: goalId }}>
        {(detail) => <GoalBody detail={detail} onBack={onBack} />}
      </ToolView>
    </Card>
  );
}

export function GoalBody({ detail: d, onBack }: { detail: GoalData; onBack?: () => void }) {
  const date = useDates();
  const grade = d.manager ?? d.ai;
  const note = d.manager ? d.manager.note : d.ai?.reasoning;
  const untracked = !d.spec;
  const delegated = Boolean(d.spec?.delegated);
  const automatic = Boolean(d.spec?.source);
  const by = d.manager ? `Graded by ${d.manager.gradedByName || "your manager"}` : "Graded by AI";
  return (
    <>
      <Header title={d.goal.title} sub={d.l1?.title} right={!grade && delegated ? <Badge>Delegated</Badge> : <TierBadge tier={grade?.tier} />} onBack={onBack} />
      {untracked && <Message tone="lemon">No tracker yet, so progress isn't measured.</Message>}
      {!grade && delegated && <Message tone="lemon">Someone else judges this goal. It has no grade from them yet.</Message>}
      {d.spec?.untrackable && <Message tone="lemon">{d.spec.untrackable.reason}</Message>}
      {d.howToLog && d.howToLog.needs.length > 0 && (
        <Message tone="lemon">Still needed from you: {d.howToLog.needs.map((n) => n.text).join(". ")}.</Message>
      )}
      {grade && (
        <div>
          {note && <p>{note}</p>}
          <p class="sub">{by}, {date(grade.gradedAt)}</p>
        </div>
      )}
      <Level tiers={d.spec?.tiers ?? null} current={(grade?.tier as Tier | undefined) ?? null} />
      {d.timeline && <GoalTimeline d={d} t={d.timeline} />}
      <TargetMeter d={d} />
      {d.claims && d.claims.length > 0 && (
        <Section title="Asked your manager to confirm">
          <Rows items={d.claims} initial={3} render={(c) => (
            <Row key={c.id} title={c.subjectLabel} sub={c.decision?.note || c.text}
              badge={<Badge tone={c.status === "confirmed" ? "mint" : c.status === "declined" ? "peach" : "lemon"}>{c.status === "confirmed" ? "Confirmed" : c.status === "declined" ? "Not confirmed" : "Waiting"}</Badge>} />
          )} />
        </Section>
      )}
      {d.submissions && <Submissions data={d.submissions} />}
      {!d.submissions && d.windows && d.windows.length > 0 && (
        <Section title="Logged so far">
          <Rows items={d.windows} initial={4} render={(w) => (
            <Row key={w.key} title={w.label} right={
              <span>{w.total !== null ? `${w.total}${w.unit ? ` ${w.unit}` : ""}` : `${w.entries} ${w.entries === 1 ? "entry" : "entries"}`}</span>
            } />
          )} />
        </Section>
      )}
      {!d.submissions && !d.windows && d.entries && d.entries.length > 0 && (
        <Section title="Latest entries">
          <Rows items={d.entries} initial={3} render={(e) => (
            <Row key={e.ts} title={e.cells.map((c) => c.value).filter(Boolean).join(", ") || e.note || "Entry"} sub={date(e.ts)} />
          )} />
        </Section>
      )}
      {!untracked && !delegated && d.entryCount === 0 && !automatic && <p class="sub">Nothing logged yet.</p>}
      {!delegated && !automatic && (
        <Footer>
          <GoalActions goal={d.goal} hasTracker={!untracked} />
        </Footer>
      )}
    </>
  );
}

/** Where the goal stands on the four levels, and what the next one takes. */
function Level({ tiers, current }: { tiers: Parameters<typeof Ladder>[0]["tiers"]; current: Tier | null }) {
  const [all, setAll] = useState(false);
  const described = (tiers ?? []).filter((t) => t.criterion?.trim());
  if (!current && described.length === 0) return null;
  const next = TIERS[current ? TIERS.findIndex((t) => t.value === current) + 1 : 1];
  const takes = next && described.find((t) => t.key === next.value)?.criterion;
  return (
    <>
      <TierSteps tier={current} />
      {next && takes && (
        <Section title={`Next: ${next.label}`}>
          <p>{takes}</p>
        </Section>
      )}
      {all ? <Ladder tiers={tiers} current={current} /> : described.length > 0 && (
        <button type="button" class="more" onClick={() => setAll(true)}>
          See {described.length === 4 ? "all four levels" : "every level"}
        </button>
      )}
    </>
  );
}

const periodAt = (t: Timeline | undefined) => t?.periods?.find((p) => p.start <= t.today && t.today <= p.end);

/** The goal's number against its target. Results from before that was sent show the newest period instead. */
function TargetMeter({ d }: { d: GoalData }) {
  const pace = d.timeline?.target;
  if (pace) {
    return (
      <Section title="Against the target" right={<Badge tone={pace.tone as Tone}>{pace.label}</Badge>}>
        <p>{pace.text.slice(pace.label.length + 2)}</p>
        {pace.op === ">=" && <Meter value={pace.have} max={pace.need} label="The number against its target" />}
      </Section>
    );
  }
  const target = d.spec?.target;
  const latest = d.windows?.[0];
  if (!latest || latest.total === null || !target || (target.op !== ">=" && target.op !== ">")) return null;
  const now = periodAt(d.timeline)?.label === latest.label && d.timeline?.word !== "check-in";
  const name = now ? `This ${d.timeline!.word}` : latest.label;
  return (
    <Section title={`${name}: ${latest.total} of ${target.value}${latest.unit ? ` ${latest.unit}` : ""}`}>
      <Meter value={latest.total} max={target.value} label={`${name} against the target`} />
    </Section>
  );
}

function GoalTimeline({ d, t }: { d: GoalData; t: Timeline }) {
  const date = useDates();
  const { canWrite } = useCard();
  const { periods, counts } = t;
  const end = t.dueDate && (
    <Row title={t.daysLeft !== null && t.daysLeft < 0 ? "Goal ended" : "Goal ends"} sub={date(t.dueDate)} right={<span>{daysLeftText(t.daysLeft)}</span>} />
  );
  const measured = t.automatic && (
    <Row title={t.reading ? "Latest value" : "Measured automatically"}
      sub={t.reading ? `Measured automatically, ${/^\d{4}-/.test(t.reading.asOf) ? date(t.reading.asOf) : t.reading.asOf}` : "Nothing to log by hand."}
      right={t.reading && <strong class="goal-figure">{t.reading.text}</strong>} />
  );
  if (!periods || !counts || (periods.length === 0 && !t.runs?.length)) {
    if (!end && !measured) return null;
    const elapsed = Boolean(t.startDate && t.dueDate && t.startDate < t.dueDate);
    return (
      <Section title={elapsed ? "Time passed" : "Timeline"}>
        {t.startDate && t.dueDate && (
          <TimelineBar start={t.startDate} end={t.dueDate} today={t.today} runs={null} kind="elapsed"
            label={`Time passed from ${date(t.startDate)} to ${date(t.dueDate)}, not progress`} />
        )}
        <ul class="rows">{measured}{end}</ul>
      </Section>
    );
  }

  type Period = NonNullable<Timeline["periods"]>[number];
  const plan = d.howToLog?.tracker === "COMPOSED";
  const row = (p: Period, sub: string, late: boolean) => (
    <Row key={p.key} title={p.label} sub={[sub, range(p) !== p.label && range(p)].filter(Boolean).join(", ")}
      badge={late && <Badge tone="peach">Missing</Badge>}
      right={p.canLog && canWrite && (
        <GoalActions goal={d.goal} hasTracker size="sm" kind="secondary"
          target={{ name: p.label, ...(plan ? { period: p.key } : late ? { date: p.end } : {}) }} />
      )} />
  );
  const range = (p: Period) => (p.start === p.end ? date(p.start) : `${date(p.start)} to ${date(p.end)}`);
  const missing = periods.filter((p) => p.state === "owed");
  const current = periods.find((p) => p.state === "current");
  const next = periods.find((p) => p.state === "future");
  const summary = `${counts.logged} logged, ${counts.missing} missing, ${counts.upcoming} still to come`;
  return (
    <Section title="Timeline">
      <Stats figures>
        <Stat label="Logged" value={`${counts.logged} of ${counts.total}`} />
        <Stat label="Missing" value={counts.missing} />
        <Stat label="Still to come" value={counts.upcoming} />
      </Stats>
      {!t.runs ? (
        <>
          <PeriodGrid periods={periods} />
          {periods[0]!.state === "before" && <p class="hint">Faint boxes are from before tracking began.</p>}
        </>
      ) : (
        <>
          <TimelineBar start={t.runs[0]!.start} end={t.runs.at(-1)!.end} today={t.today} runs={t.runs} kind="periods" label={summary} />
          <div class="legend" aria-hidden="true">
            <span class="logged">Logged</span>
            {counts.missing > 0 && <span class="missing">Missing</span>}
            <span>Still to come</span>
            <span class="today">Today</span>
          </div>
        </>
      )}
      <Rows items={missing} initial={5} render={(p) => row(p, "", true)} />
      <ul class="rows">
        {current && row(current, t.word === "check-in" ? "Now" : `This ${t.word}`, false)}
        {next && row(next, "Next", false)}
        {end}
      </ul>
    </Section>
  );
}

/** What each tier takes for this goal, with the current one marked. */
export function Ladder({ tiers, current }: {
  tiers: ReadonlyArray<{ key: string; criterion: string | null }> | null;
  current: string | null;
}) {
  const rungs = (tiers ?? []).filter((t) => t.criterion?.trim());
  if (rungs.length === 0) return null;
  return (
    <Section title="What each tier takes">
      <Rows items={rungs} render={(t) => (
        <Row key={t.key} title={TIERS.find((x) => x.value === t.key)?.label ?? t.key} sub={t.criterion}
          badge={t.key === current && <Badge tone={TIERS.find((x) => x.value === t.key)?.tone}>You're here</Badge>} />
      )} />
    </Section>
  );
}
