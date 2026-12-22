/** team_overview: the whole team, whoever needs the manager first. */

import { mountCard, type CardProps } from "../lib/index.js";
import { TeamCard, TeamOverview, type Overview } from "../shared/team.js";

function View({ data }: CardProps<Overview>) {
  return <TeamCard home={(nav) => <TeamOverview data={data} nav={nav} />} />;
}

mountCard<Overview>(View, { tool: "team_overview" });
