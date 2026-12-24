"use client";

/**
 * What the shell's logo has to know about the agent but can't see from where
 * it is mounted: that the microphone is on, and that the page itself already
 * shows the conversation (so the logo leads to it instead of opening the dock).
 * Also which exchange's cards the person asked to see again beside the chat.
 */

import { useSyncExternalStore } from "react";

function flag(start = false) {
  let on = start;
  const listeners = new Set();
  const subscribe = (l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  return {
    set(next) {
      if (next === on) return;
      on = next;
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore(subscribe, () => on, () => start),
  };
}

const listening = flag();
const onPage = flag();

export const setListeningFlag = listening.set;
export const useAgentListening = listening.use;
export const setConversationOnPage = onPage.set;
export const useConversationOnPage = onPage.use;

const staged = flag(null);
export const pickStagedTurn = staged.set;
export const useStagedTurnId = staged.use;
