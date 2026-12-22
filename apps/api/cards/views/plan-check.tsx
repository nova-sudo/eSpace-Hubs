/** check_goal_plan: what is wrong with the goal plan, worst first. */

import type { checkGoalPlan } from "../../src/modules/mcp/analysis.js";
import {
  ActionButton, Badge, Card, Footer, Header, Row, Rows, askAssistant, can, mountCard, useAction, useCard,
  useViews, type CardProps, type Tone,
} from "../lib/index.js";
import { GoalView } from "../shared/goal-view.js";

type Data = ReturnType<typeof checkGoalPlan>;
type Severity = Data["issues"][number]["severity"];

const SEVERITY: Record<Severity, { label: string; tone: Tone }> = {
  fix: { label: "Fix", tone: "peach" },
  check: { label: "Check", tone: "lemon" },
  tip: { label: "Tip", tone: "sky" },
};

function PlanCheck({ data }: CardProps<Data>) {
  const { canWrite } = useCard();
  const { view, open, back } = useViews<string | null>(null);
  const fix = useAction(() =>
    askAssistant("Help me fix the problems check_goal_plan found, one at a time, starting with the most serious. Show me each change before you save it."),
  );
  if (view) return <GoalView goalId={view} onBack={back} />;
  const { counts, issues } = data;
  const parts = [
    counts.fix && `${counts.fix} to fix`,
    counts.check && `${counts.check} to check`,
    counts.tip && `${counts.tip} ${counts.tip === 1 ? "tip" : "tips"}`,
  ].filter(Boolean);
  return (
    <Card>
      <Header title={data.ok ? "Your plan holds together" : "Your plan has some gaps"} sub={parts.join(", ") || "Weights, dates and trackers all check out."} />
      <Rows items={issues} render={(x, i) => (
        <Row key={i} title={x.title ?? "Whole plan"} sub={x.issue}
          badge={<Badge tone={SEVERITY[x.severity].tone}>{SEVERITY[x.severity].label}</Badge>}
          // Objective problems (weights, no goals) have no goal page to open.
          onOpen={x.goalId && x.level === "goal" && can.callTools() ? () => open(x.goalId!) : undefined} />
      )} />
      {!data.ok && canWrite && can.sendMessage() && (
        <Footer>
          <ActionButton action={fix} doneLabel="Asked">Fix with the assistant</ActionButton>
        </Footer>
      )}
    </Card>
  );
}

mountCard<Data>(PlanCheck, { tool: "check_goal_plan" });
