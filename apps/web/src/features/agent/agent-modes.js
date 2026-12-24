/**
 * The three things the agent's input offers. A mode changes the hint, the
 * ready-made asks, and (`intent`) what the agent is told about a typed message.
 * `starters` are sent as they are.
 */

const MODES = [
  { id: "ask", label: "Ask", tone: "sky", intent: null },
  {
    id: "log",
    label: "Log work",
    tone: "mint",
    intent: "They chose “Log work”: unless it says otherwise, the message is work they did and want recorded.",
  },
  {
    id: "ready",
    label: "Get ready",
    tone: "lav",
    intent: "They chose “Get ready”: unless it says otherwise, the message names something they want prepared.",
  },
];

const COPY = {
  dev: {
    ask: { hint: "Ask, or say what you did", starters: ["What needs my attention?", "How are my goals?", "What does the next tier need?"] },
    log: { hint: "Say what you did", starters: ["Log my week"] },
    ready: { hint: "What should I get ready?", starters: ["Prepare my evidence", "Plan the rest of the cycle"] },
  },
  manager: {
    ask: { hint: "Ask about your team", starters: ["Who on my team needs me?", "What is waiting on me?"] },
    log: { hint: "Say what you want recorded", starters: ["Grade goals"] },
    ready: { hint: "What should I get ready?", starters: ["Assign a goal"] },
  },
};

const PLAIN = { hint: "Ask, or say what you did", starters: [] };

export const modesFor = (hubId) => MODES.map((m) => ({ ...m, ...(COPY[hubId]?.[m.id] ?? PLAIN) }));
