/** get_goal: one goal in depth. */

import type { GoalDetail } from "../../src/modules/mcp/data.js";
import { Card, mountCard, type CardProps } from "../lib/index.js";
import { GoalBody } from "../shared/goal-view.js";

function Goal({ data }: CardProps<GoalDetail>) {
  return (
    <Card>
      <GoalBody detail={data} />
    </Card>
  );
}

mountCard<GoalDetail>(Goal, { tool: "get_goal" });
