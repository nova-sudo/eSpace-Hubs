/** waiting_on_me: disputes, approvals, packets and goals to judge, across the team. */

import { Header, mountCard, type CardProps } from "../lib/index.js";
import { TeamCard, WaitingList, type Waiting } from "../shared/team.js";

function View({ data }: CardProps<Waiting>) {
  return (
    <TeamCard
      home={(nav) => (
        <>
          <Header title="Waiting on you" sub={data.total > 0 ? `${data.total} ${data.total === 1 ? "thing" : "things"} across your team` : undefined} />
          <WaitingList data={data} nav={nav} />
        </>
      )}
    />
  );
}

mountCard<Waiting>(View, { tool: "waiting_on_me" });
