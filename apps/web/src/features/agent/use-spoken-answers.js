"use client";

/** A spoken question gets a spoken answer, once the whole answer is there. Mounted once, by the shell. */

import { useEffect, useRef } from "react";
import { useConversation } from "./agent-store";
import { spokenText } from "./conversation";
import { speak, stopSpeaking } from "./use-voice";

export function useSpokenAnswers() {
  const latest = useConversation().turns.at(-1);
  const speaking = useRef(null);
  useEffect(() => {
    if (!latest?.voice) return;
    if (latest.status === "running") speaking.current = latest.id;
    else if (speaking.current === latest.id) {
      speaking.current = null;
      if (latest.status === "waiting") speak(`${spokenText(latest)} Please confirm it on the screen.`);
      else if (latest.status === "done") speak(spokenText(latest));
    }
  }, [latest]);
  useEffect(() => stopSpeaking, []);
}
