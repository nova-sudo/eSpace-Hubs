/** goal_health: every goal's status, filtered by tapping one. */

import { SEVERITY, STATUS_META, type GoalStatusKey } from "@espace-devhub/shared/goal-specs";
import { useState } from "preact/hooks";
import type { goalHealthView } from "../../src/modules/mcp/views.js";
import {
  Card, Filters, Header, Row, Rows, StatusBadge, can, mountCard, useViews, type CardProps,
} from "../lib/index.js";
import { GoalView } from "../shared/goal-view.js";

type Data = ReturnType<typeof goalHealthView>;
type Filter = GoalStatusKey | "delegated" | "all";

const rank = (status: string) => {
  const i = SEVERITY.indexOf(status as GoalStatusKey);
  return i < 0 ? SEVERITY.length : i;
};

function GoalHealth({ data }: CardProps<Data>) {
  const { view, open, back } = useViews<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  if (view) return <GoalView goalId={view} onBack={back} />;
  const goals = data.objectives.flatMap((o) => o.goals).sort((a, b) => rank(a.status) - rank(b.status));
  if (goals.length === 0) {
    return (
      <Card>
        <Header title="No goals yet" sub="Ask the assistant to add one, or paste your goals to import them." />
      </Card>
    );
  }
  const attention = goals.filter((g) => ["behind", "not-logged", "needs-setup", "unclassified"].includes(g.status)).length;
  const options: Array<{ value: Filter; label: string; count: number }> = [
    { value: "all", label: "All", count: goals.length },
    ...SEVERITY.map((s) => ({ value: s, label: STATUS_META[s].label, count: goals.filter((g) => g.status === s).length })),
    { value: "delegated", label: "Delegated", count: goals.filter((g) => g.status === "delegated").length },
  ];
  return (
    <Card>
      <Header title="Goal health"
        sub={attention === 0 ? "Every goal is on track." : `${attention} of ${goals.length} ${goals.length === 1 ? "goal needs" : "goals need"} attention`} />
      <Filters label="Show goals by status" options={options} value={filter} onChange={setFilter} />
      <Rows key={filter} items={filter === "all" ? goals : goals.filter((g) => g.status === filter)} render={(g) => (
        <Row key={g.id} title={g.title} sub={g.reason} badge={<StatusBadge status={g.status} />}
          onOpen={can.callTools() ? () => open(g.id) : undefined} />
      )} />
    </Card>
  );
}

mountCard<Data>(GoalHealth, { tool: "goal_health" });
