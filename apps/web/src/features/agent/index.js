/**
 * The agent. One conversation per tab, shown in the shell's dock
 * (components/shell/agent-presence.jsx) or as a whole page (AgentHome).
 * Which hubs have it is decided in features/hubs (agent-home.js).
 */
export { AgentHome } from "./agent-home";
export { AgentDock } from "./agent-dock";
export { useConversation } from "./agent-store";
export { useAgentListening, useConversationOnPage } from "./presence-flags";
export { useSpokenAnswers } from "./use-spoken-answers";
