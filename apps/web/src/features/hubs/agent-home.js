/**
 * Hubs that open on the agent (features/agent) instead of a dashboard: the
 * ones the agent has tools for. They get the shell with the icon bar and the
 * agent's logo on every page (components/shell/agent-header.jsx and
 * agent-presence.jsx), and their dashboard lives at /overview. Take a hub out
 * of this set and it opens on its dashboard under the row of tabs again.
 *
 * What the home shows under the centred logo is picked in app/[hub]/page.jsx:
 *   dev      the goals map; the logo opens the dock, as on every other page
 *   manager  the conversation itself (AgentHome). While it is mounted it says
 *            so (features/agent/presence-flags.js), so the shell opens no
 *            second copy in the dock: the logo leads to the page's own input,
 *            and moves to the corner once there is a conversation to read.
 */
const AGENT_HOME_HUBS = new Set(["dev", "manager"]);

export const hasAgentHome = (hubId) => AGENT_HOME_HUBS.has(hubId);

/**
 * Hubs whose home is the map of the person's goals. They have no Goals page:
 * `/goals` leads to the map, `/goals/<id>` is still one goal's page.
 */
const MAP_HOME_HUBS = new Set(["dev"]);

export const hasGoalsMap = (hubId) => MAP_HOME_HUBS.has(hubId);

/** Path of the hub's dashboard, without the hub prefix. */
export const overviewPath = (hubId) => (hasAgentHome(hubId) ? "/overview" : "");
