/** list_goals: the goal tree, objective by objective. */

import type { goalListView } from "../../src/modules/mcp/views.js";
import {
  Badge, Card, Header, Row, Rows, Section, can, mountCard, useDates, useViews, type CardProps,
} from "../lib/index.js";
import { GoalView } from "../shared/goal-view.js";

type Data = ReturnType<typeof goalListView>;
type Goal = Data["sharedGoals"][number];

function Goals({ data }: CardProps<Data>) {
  const { view, open, back } = useViews<string | null>(null);
  if (view) return <GoalView goalId={view} onBack={back} />;
  const { goals, objectives, sharedGoals } = data.totals;
  if (goals + objectives + sharedGoals === 0) {
    return (
      <Card>
        <Header title="No goals yet" sub="Ask the assistant to add one, or paste your goals to import them." />
      </Card>
    );
  }
  return (
    <Card>
      <Header title="Your goals" sub={`${count(goals, "goal")} in ${count(objectives, "objective")}`} />
      {data.objectives.map((o) => (
        <Section key={o.id} title={o.title} right={o.weightage > 0 && <Badge>{o.weightage}%</Badge>}>
          <GoalRows goals={o.goals} open={open} empty="No goals under this objective." />
        </Section>
      ))}
      {data.sharedGoals.length > 0 && (
        <Section title="Shared by your manager">
          <GoalRows goals={data.sharedGoals} open={open} />
        </Section>
      )}
    </Card>
  );
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function GoalRows({ goals, open, empty }: { goals: Goal[]; open: (id: string) => void; empty?: string }) {
  const date = useDates();
  return (
    <Rows items={goals} empty={empty} render={(g) => (
      <Row key={g.id} title={g.title}
        sub={[g.dueDate && `Due ${date(g.dueDate)}`, g.priority && `${g.priority} priority`, g.weightage > 0 && `weight ${g.weightage}%`]
          .filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase())}
        onOpen={can.callTools() ? () => open(g.id) : undefined} />
    )} />
  );
}

mountCard<Data>(Goals, { tool: "list_goals" });
