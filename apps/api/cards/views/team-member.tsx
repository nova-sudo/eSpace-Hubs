/** team_member: one report's goals, and what they need from the manager. */

import { Header, mountCard, type CardProps } from "../lib/index.js";
import { TeamCard, TeamPerson, type Member } from "../shared/team.js";

function View({ data }: CardProps<Member>) {
  return (
    <TeamCard
      home={(nav) => (
        <>
          <Header title={data.person.name} />
          <TeamPerson data={data} nav={nav} />
        </>
      )}
    />
  );
}

mountCard<Member>(View, { tool: "team_member" });
