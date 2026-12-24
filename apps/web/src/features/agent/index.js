/**
 * The agent. One conversation per tab, shown in the shell's dock
 * (components/shell/agent-presence.jsx) or as a whole page (AgentHome). On a
 * wide screen, when the agent has something to show, the chat takes the left
 * third of the page and what is shown (AgentStage) the rest.
 * Which hubs have it is decided in features/hubs (agent-home.js).
 */
export { AgentHome } from "./agent-home";
export { AgentDock } from "./agent-dock";
export { AgentStage } from "./agent-stage";
export { stageTurn } from "./conversation";
export { useConversation } from "./agent-store";
export { useAgentListening, useConversationOnPage, useStagedTurnId } from "./presence-flags";
export { useSpokenAnswers } from "./use-spoken-answers";
