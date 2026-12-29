/**
 * The agent. One conversation per tab, shown in the shell's dock
 * (components/shell/agent-presence.jsx), one exchange at a time, or as a whole
 * page (AgentHome). What it shows goes on the page itself: this feature turns
 * a run's events into the page's arrangement (lib/arrangement.js), and the
 * shell and the pages draw it.
 * Which hubs have it is decided in features/hubs (agent-home.js).
 */
export { AgentHome } from "./agent-home";
export { AgentDock } from "./agent-dock";
export { CardPiece } from "./card-piece";
export { AgentMemoryPanel } from "./memory-panel";
export { useOpening } from "./opening";
export { HomePins, PinnedViews } from "./pinned-views";
export { AgentNotes, NotesTab } from "./agent-notes";
export { openNotes, shownExchange } from "./conversation";
export { noteFromPage, useConversation } from "./agent-store";
export { exchangeAfterLeaving, showExchange, useAgentListening, useConversationOnPage, useShownExchangeId } from "./presence-flags";
export { useSpokenAnswers } from "./use-spoken-answers";
