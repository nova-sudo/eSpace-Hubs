/** get_goal: one goal in depth. */

import { Card, mountCard, type CardProps } from "../lib/index.js";
import { GoalBody, type GoalData } from "../shared/goal-view.js";

function Goal({ data }: CardProps<GoalData>) {
  return (
    <Card>
      <GoalBody detail={data} />
    </Card>
  );
}

mountCard<GoalData>(Goal, { tool: "get_goal" });
