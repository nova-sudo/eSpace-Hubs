"use client";

/** The one conversation, bound to the active hub. The dock and the home page both use this. */

import { useCallback, useRef } from "react";
import { useActiveHubStrict } from "@/features/hubs";
import { answerApproval, clearNotes, resetConversation, retry, send, stop, undoClear, useCanUndoClear, useConversation } from "./agent-store";
import { stopSpeaking } from "./use-voice";

export function useAgent() {
  const hub = useActiveHubStrict().id;
  const { turns } = useConversation();
  const cleared = useCanUndoClear();
  const latest = turns.at(-1);
  // Something was said here, as opposed to a conversation restored from earlier.
  const asked = useRef(false);

  const say = useCallback(
    (text, voice = false, intent = null) => {
      stopSpeaking();
      asked.current = true;
      return send(text, { hub, voice, intent });
    },
    [hub],
  );
  const answer = useCallback((approved) => answerApproval(approved, { hub }), [hub]);
  const again = useCallback(() => retry({ hub }), [hub]);

  return { hub, turns, latest, busy: latest?.status === "running", asked, say, answer, again, stop, reset: resetConversation, clear: clearNotes, cleared, undoClear };
}
