/** progress_report: delivery numbers and goals over the last weeks. */

import type { progressReport } from "../../src/modules/mcp/analysis.js";
import {
  Badge, Card, Header, Message, Row, Rows, Section, Sparkline, can, mountCard, useViews, type CardProps,
} from "../lib/index.js";
import { GoalView } from "../shared/goal-view.js";

type Data = ReturnType<typeof progressReport>;
/** The result once there is at least one snapshot. */
type Report = Exclude<Data, { message: string }>;
type Metric = keyof Report["headline"];

const METRICS: Array<{ key: Metric; label: string; unit?: string; lowerIsBetter?: boolean }> = [
  { key: "merged", label: "Merged PRs" },
  { key: "reviews", label: "Reviews given" },
  { key: "turnaround", label: "Turnaround", unit: "h", lowerIsBetter: true },
  { key: "linkage", label: "Jira linkage", unit: "%" },
  { key: "rounds", label: "Rounds per PR", lowerIsBetter: true },
];

/** "W51-2026" reads better as "W51". */
const week = (key: string) => key.replace(/-\d{4}$/, "");

function Progress({ data }: CardProps<Data>) {
  if (data.headline) return <Trend data={data} />;
  return (
    <Card>
      <Header title="No weekly snapshots yet" sub="They are saved every week, and when you open the dashboard." />
    </Card>
  );
}

function Trend({ data }: { data: Report }) {
  const { view, open, back } = useViews<string | null>(null);
  if (view) return <GoalView goalId={view} onBack={back} />;
  const measured = data.weeks - data.partialWeeks.length;
  // Weeks saved before a new goal tree only hold goals that are gone now.
  const goals = data.goals.filter((g) => g.title !== null);
  return (
    <Card>
      <Header title="Progress" sub={data.weeks === 1 ? week(data.from) : `${week(data.from)} to ${week(data.to)}, ${data.weeks} weeks`} />
      {measured === 0 && (
        <Message>
          {goals.length > 0 ? "Delivery wasn't measured" : "There is nothing to compare yet. Delivery wasn't measured"} in {data.partialWeeks.map(week).join(", ")}, because the
          dashboard wasn't opened {data.weeks === 1 ? "that week" : "in those weeks"}.
          {goals.length === 0 && data.goals.length > 0 && " The goals saved back then have since been replaced."}
        </Message>
      )}
      {measured > 0 && (
        <Section title="Delivery">
          <Rows items={METRICS} render={(m) => {
            const { first, last, change, series } = data.headline[m.key];
            const unit = m.unit ?? "";
            const good = m.lowerIsBetter ? change < 0 : change > 0;
            return (
              <Row key={m.key} title={`${last}${unit}`} sub={m.label}
                badge={<>
                  <Sparkline values={series} label={`${m.label}: from ${first}${unit} to ${last}${unit}`} />
                  {measured > 1 && (
                    <Badge tone={change === 0 ? "neutral" : good ? "mint" : "peach"}>
                      {change === 0 ? "Same" : `${change > 0 ? "+" : "−"}${Math.abs(change)}${unit}`}
                    </Badge>
                  )}
                </>} />
            );
          }} />
          {data.partialWeeks.length > 0 && (
            <p class="hint">Not measured in {data.partialWeeks.map(week).join(", ")}: the dashboard wasn't opened that week.</p>
          )}
        </Section>
      )}
      {goals.length > 0 && (
        <Section title="Goals">
          <Rows items={goals} render={(g) => {
            const paced = g.weeksOnPace + g.weeksBehindPace;
            return (
              <Row key={g.goalId} title={g.title}
                sub={paced > 0 ? `On track ${g.weeksOnPace} of ${paced} weeks` : `Logged in ${g.weeksWithReadings} of ${data.weeks} weeks`}
                badge={<Sparkline values={g.series.map((s) => s.cumulative)} label={`Running total over ${data.weeks} weeks`} />}
                onOpen={can.callTools() ? () => open(g.goalId) : undefined} />
            );
          }} />
        </Section>
      )}
    </Card>
  );
}

mountCard<Data>(Progress, { tool: "progress_report" });
