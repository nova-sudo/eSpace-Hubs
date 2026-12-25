/** goal_health: how far along every goal is, on one timeline. */

import { SEVERITY, type GoalStatusKey } from "@espace-devhub/shared/goal-specs";
import type { goalHealthView } from "../../src/modules/mcp/views.js";
import {
  Badge, Card, Chevron, Header, Rows, Stat, Stats, TimelineBar, can, daysLeftText, mountCard, plural, useDates, useViews,
  type CardProps, type Tone,
} from "../lib/index.js";
import { GoalView } from "../shared/goal-view.js";

type Full = ReturnType<typeof goalHealthView>;
type FullGoal = Full["objectives"][number]["goals"][number];
type Timeline = Full["timeline"];
/** A chat reopened from before the timeline existed replays a result without the new fields. */
type Added = "startDate" | "dueDate" | "automatic" | "counts" | "runs" | "reading" | "target";
type Goal = Omit<FullGoal, Added> & Partial<Pick<FullGoal, Added>>;
type Data = { timeline?: Timeline; objectives: Array<{ goals: Goal[] }> };

const rank = (status: string) => {
  const i = SEVERITY.indexOf(status as GoalStatusKey);
  return i < 0 ? SEVERITY.length : i;
};

function GoalHealth({ data }: CardProps<Data>) {
  const { view, open, back } = useViews<string | null>(null);
  const date = useDates();
  if (view) return <GoalView goalId={view} onBack={back} />;
  const goals = data.objectives.flatMap((o) => o.goals).sort((a, b) => rank(a.status) - rank(b.status));
  if (goals.length === 0) {
    return (
      <Card>
        <Header title="No goals yet" sub="Ask the assistant to add one, or paste your goals to import them." />
      </Card>
    );
  }
  const t = data.timeline;
  const setup = goals.filter((g) => g.status === "needs-setup" || g.status === "unclassified").length;
  const missing = t?.counts.missing ?? 0;
  const title = !t ? "Goal health"
    : missing > 0 ? `${plural(missing, t.word)} missing`
    : setup > 0 ? `${setup} ${setup === 1 ? "goal needs" : "goals need"} setup`
    : "Nothing missing";
  const elapsed = goals.some((g) => !g.runs && g.startDate && g.dueDate);
  const drawn = t?.start && t.end && t.start < t.end && (elapsed || goals.some((g) => g.runs?.length));
  return (
    <Card>
      <Header title={title} sub={t && timeLeft(t, date)} />
      {t && <Figures t={t} graded={goals.filter((g) => g.tier).length} total={goals.length} />}
      <div>
        {drawn && (
          <>
            <div class="axis" aria-hidden="true"><span>{date(t.start)}</span><span>{date(t.end)}</span></div>
            <div class="legend" aria-hidden="true">
              {t.counts.logged > 0 && <span class="logged">Logged</span>}
              {missing > 0 && <span class="missing">Missing</span>}
              {t.counts.upcoming > 0 && <span>Still to come</span>}
              {elapsed && <span class="elapsed">Time passed</span>}
              <span class="today">Today</span>
            </div>
          </>
        )}
        <Rows items={goals} render={(g) => (
          <GoalRow key={g.id} g={g} t={t} onOpen={can.callTools() ? () => open(g.id) : undefined} />
        )} />
      </div>
    </Card>
  );
}

function timeLeft(t: Timeline, date: (iso: string | null) => string): string {
  if (t.daysLeft === null) return "";
  if (t.sharedDue) return `${daysLeftText(t.daysLeft)}, ${t.daysLeft < 0 ? "all goals ended" : "all goals end"} ${date(t.sharedDue)}`;
  if (t.daysLeft < 0) return "Every goal has ended";
  return `Next goal ends ${t.daysLeft === 0 ? "today" : `in ${plural(t.daysLeft, "day")}`}`;
}

function Figures({ t, graded, total }: { t: Timeline; graded: number; total: number }) {
  const { ai, manager } = t.gradedBy;
  const by = ai && manager ? `${ai} by AI, ${manager} by your manager` : ai ? "By AI" : manager ? "By your manager" : undefined;
  return (
    <Stats figures>
      {t.counts.total > 0 && <Stat label="Logged" value={`${t.counts.logged} of ${t.counts.total}`} />}
      {t.counts.total > 0 && <Stat label="Missing" value={t.counts.missing} />}
      <Stat label="Goals graded" value={`${graded} of ${total}`} note={by} />
    </Stats>
  );
}

/** Title and figure, then the status, then the bar across the whole card so every goal shares one axis. */
function GoalRow({ g, t, onOpen }: { g: Goal; t: Timeline | undefined; onOpen?: () => void }) {
  const counts = g.counts && g.counts.total > 0 ? g.counts : null;
  const figure = g.reading ? `${g.reading.text}, ${g.reading.asOf}`
    : g.status === "delegated" ? "Delegated"
    : g.automatic ? "Automatic"
    : counts ? `${counts.logged} of ${counts.total}` : null;
  const reason = counts?.missing ? `${counts.missing} missing` : g.reason;
  const status = [g.statusLabel === figure ? null : g.statusLabel, reason].filter(Boolean).join(", ");
  const dated = g.startDate && g.dueDate && g.startDate <= g.dueDate;
  const body = (
    <>
      <span class="goal-line">
        <span class="row-title grow">{g.title}</span>
        {figure && <span class="goal-figure">{figure}</span>}
        {onOpen && <Chevron turn="right" />}
      </span>
      {status && <span class="row-sub">{status}</span>}
      {g.target && <span class="row-sub"><Badge tone={g.target.tone as Tone}>{g.target.label}</Badge> {g.target.text.slice(g.target.label.length + 2)}</span>}
      {t?.start && t.end && (g.runs?.length ? (
        <TimelineBar start={t.start} end={t.end} today={t.today} runs={g.runs} kind="periods"
          label={`${counts?.logged ?? 0} logged, ${counts?.missing ?? 0} missing, ${counts?.upcoming ?? 0} still to come`} />
      ) : dated && (
        <TimelineBar start={t.start} end={t.end} today={t.today} runs={null} kind="elapsed" from={g.startDate!} to={g.dueDate!}
          label="Time passed, not progress" />
      ))}
    </>
  );
  return (
    <li class="row">
      {onOpen ? <button type="button" class="goal-row" onClick={onOpen}>{body}</button> : <div class="goal-row">{body}</div>}
    </li>
  );
}

mountCard<Data>(GoalHealth, { tool: "goal_health" });
