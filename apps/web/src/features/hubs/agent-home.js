/**
 * Hubs that open on the agent (features/agent) instead of a dashboard: the
 * ones the agent has tools for. Their dashboard lives at /overview and their
 * page tabs move into the menu. Take a hub out of this set and it opens on
 * its dashboard again.
 */
const AGENT_HOME_HUBS = new Set(["dev", "manager"]);

export const hasAgentHome = (hubId) => AGENT_HOME_HUBS.has(hubId);

/** Path of the hub's dashboard, without the hub prefix. */
export const overviewPath = (hubId) => (hasAgentHome(hubId) ? "/overview" : "");
