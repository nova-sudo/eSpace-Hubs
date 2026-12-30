/** team_deliverables: what a report handed in for one goal, with its files. */

import { Header, mountCard, type CardProps } from "../lib/index.js";
import { TeamCard, TeamDeliverables, type Delivered } from "../shared/team.js";

function View({ data }: CardProps<Delivered>) {
  return (
    <TeamCard
      home={() => (
        <>
          <Header title={`What ${data.person.name} delivered`} sub={data.goal.title} />
          <TeamDeliverables data={data} />
        </>
      )}
    />
  );
}

mountCard(View, { tool: "team_deliverables" });
