/** team_goal: one goal of a report, with its grades, readings and evidence. */

import { Header, mountCard, type CardProps } from "../lib/index.js";
import { TeamCard, TeamGoal, type Goal } from "../shared/team.js";

function View({ data }: CardProps<Goal>) {
  return (
    <TeamCard
      home={(_nav, decision) => (
        <>
          <Header title={data.goal.title} sub={data.person.name} />
          <TeamGoal data={data} {...decision} />
        </>
      )}
    />
  );
}

mountCard<Goal>(View, { tool: "team_goal" });
