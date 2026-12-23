/** list_goals: the goal tree, objective by objective, with where each goal stands. */

import type { goalListView } from "../../src/modules/mcp/views.js";
import {
  Badge, Card, Header, Row, Rows, Section, TierBadge, can, mountCard, plural, useDates, useViews, type CardProps,
} from "../lib/index.js";
import { GoalView } from "../shared/goal-view.js";

type Data = ReturnType<typeof goalListView>;
type FullGoal = Data["sharedGoals"][number];
/** A chat reopened from before statuses were listed replays goals without them. */
type Goal = Omit<FullGoal, "status" | "statusLabel" | "tier"> & Partial<Pick<FullGoal, "status" | "statusLabel" | "tier">>;

function Goals({ data }: CardProps<Data>) {
  const { view, open, back } = useViews<string | null>(null);
  const date = useDates();
  if (view) return <GoalView goalId={view} onBack={back} />;
  const { goals, objectives, sharedGoals } = data.totals;
  if (goals + objectives + sharedGoals === 0) {
    return (
      <Card>
        <Header title="No goals yet" sub="Ask the assistant to add one, or paste your goals to import them." />
      </Card>
    );
  }
  const all: Goal[] = [...data.objectives.flatMap((o) => o.goals), ...data.sharedGoals];
  const due = all[0]?.dueDate;
  const sharedDue = due && all.length > 1 && all.every((g) => g.dueDate === due) ? due : null;
  return (
    <Card>
      <Header title="Your goals" sub={sharedDue
        ? `${plural(all.length, "goal")}, all due ${date(sharedDue)}`
        : `${plural(goals, "goal")} in ${plural(objectives, "objective")}`} />
      {data.objectives.map((o) => (
        <Section key={o.id} title={o.title} right={o.weightage > 0 && <Badge>{o.weightage}%</Badge>}>
          <GoalRows goals={o.goals} open={open} hideDue={!!sharedDue} empty="No goals under this objective." />
        </Section>
      ))}
      {data.sharedGoals.length > 0 && (
        <Section title="Shared by your manager">
          <GoalRows goals={data.sharedGoals} open={open} hideDue={!!sharedDue} />
        </Section>
      )}
    </Card>
  );
}

function GoalRows({ goals, open, hideDue, empty }: {
  goals: Goal[];
  open: (id: string) => void;
  hideDue: boolean;
  empty?: string;
}) {
  const date = useDates();
  const sub = (g: Goal) => {
    const due = g.dueDate && !hideDue && `due ${date(g.dueDate)}`;
    const parts = g.status === undefined
      ? [due, g.priority && `${g.priority} priority`, g.weightage > 0 && `weight ${g.weightage}%`]
      : [g.statusLabel, g.tier && `graded by ${g.tier.source === "ai" ? "AI" : "your manager"}`, due];
    return parts.filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase());
  };
  return (
    <Rows items={goals} empty={empty} render={(g) => (
      <Row key={g.id} title={g.title} sub={sub(g)}
        badge={g.status === undefined ? null : g.tier ? <TierBadge tier={g.tier.tier} /> : <Badge>No grade yet</Badge>}
        onOpen={can.callTools() ? () => open(g.id) : undefined} />
    )} />
  );
}

mountCard<Data>(Goals, { tool: "list_goals" });
