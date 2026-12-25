/** compare_goals: two to four goals beside each other. */

import type { GoalComparison } from "../../src/modules/mcp/compare.js";
import {
  Badge, Card, Header, TierBadge, can, daysLeftText, mountCard, useViews, type CardProps, type Tone,
} from "../lib/index.js";
import { GoalView } from "../shared/goal-view.js";

type Goal = GoalComparison["goals"][number];

function CompareGoals({ data }: CardProps<GoalComparison>) {
  const { view, open, back } = useViews<string | null>(null);
  if (view) return <GoalView goalId={view} onBack={back} />;
  return (
    <Card>
      <Header title={`${data.goals.length} goals side by side`} sub={data.note} />
      <ul class="compare">
        {data.goals.map((g) => <Column key={g.id} g={g} onOpen={can.callTools() ? () => open(g.id) : undefined} />)}
      </ul>
    </Card>
  );
}

function Column({ g, onOpen }: { g: Goal; onOpen?: () => void }) {
  const periods = g.logged ? `${g.logged.done} of ${g.logged.total}` : g.automatic ? "Automatic" : "None yet";
  return (
    <li>
      <h2>{g.title}</h2>
      <p class="compare-value">
        <strong>{g.value ?? "No number"}</strong>
        <span class="hint">{g.target ? `Target ${g.target}` : "No target to hold it against"}</span>
      </p>
      <p>{g.pace ? <Badge tone={g.pace.tone as Tone}>{g.pace.label}</Badge> : <Badge>No pace</Badge>}</p>
      <dl>
        <div><dt>Periods logged</dt><dd>{periods}</dd></div>
        <div><dt>Time left</dt><dd>{daysLeftText(g.daysLeft) || "No end date"}</dd></div>
        <div><dt>Level</dt><dd><TierBadge tier={g.tier?.key} /></dd></div>
      </dl>
      {onOpen ? <button type="button" class="more" aria-label={`Open ${g.title}`} onClick={onOpen}>Open goal</button> : <span />}
    </li>
  );
}

mountCard<GoalComparison>(CompareGoals, { tool: "compare_goals" });
