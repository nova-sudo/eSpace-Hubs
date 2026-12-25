"use client";

/**
 * Writing to the agent, without how it looks: the draft, what it is about,
 * the microphone and the keys. The bar's box (box-input.jsx) and the manager's
 * empty home (prompt-bar.jsx) draw it. `active` is false while the box is
 * closed, `hinting` also while the field is out of sight. `line` takes the
 * place of the typed hints.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { modesFor } from "./agent-modes";
import { useTypedHint } from "./use-typed-hint";
import { stopSpeaking, useVoice } from "./use-voice";

/** Enter was pressed while an answer was still coming. */
export const STILL = "Still answering. Press Enter again when it’s done.";
const VOICE_NOTE = "Pause to send, Esc to cancel. Some browsers send the audio to their maker to turn it into text.";
export const finePointer = () => window.matchMedia("(pointer: fine)").matches;

export function usePrompt({ hub, onSend, onStop, busy, active = true, hinting = active, placeholder, line = null }) {
  const [draft, setDraft] = useState("");
  const [modeId, setModeId] = useState("ask");
  // Enter was pressed while an answer was still coming.
  const [held, setHeld] = useState(false);
  const input = useRef(null);
  const modes = modesFor(hub);
  const mode = modes.find((m) => m.id === modeId);

  const submit = useCallback(
    (text, voice) => {
      if (!onSend(text, voice, mode.intent)) {
        setHeld(busy && text.trim() !== "");
        return;
      }
      setDraft("");
      // A mode is about one message; the next one may be a question again.
      setModeId("ask");
    },
    [onSend, mode.intent, busy],
  );
  const voice = useVoice({ onWords: setDraft, onDone: (text) => submit(text, true) });
  const { cancel, listening } = voice;
  const hints = listening ? ["Listening…"] : line ? [line] : placeholder && modeId === "ask" ? [placeholder] : [mode.hint, ...mode.starters];
  useTypedHint(input, hints, hinting);

  const drop = useCallback(() => {
    cancel();
    setDraft("");
  }, [cancel]);

  // A closed box neither listens nor talks.
  useEffect(() => {
    if (active) return;
    stopSpeaking();
    if (listening) drop();
  }, [active, listening, drop]);

  useEffect(() => {
    if (!busy) setHeld(false);
  }, [busy]);

  // The field grows with its text, up to about six lines.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  const pick = (id) => {
    setModeId(id);
    if (finePointer()) input.current?.focus();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      stopSpeaking();
      // Handled here, so the box around it stays open.
      if (listening || busy) e.preventDefault();
      if (listening) drop();
      else if (busy) onStop();
    }
    // `isComposing`: Enter picks a word in Arabic, Japanese and other input methods.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (listening) voice.finish();
      else submit(draft, false);
    }
  };

  const field = {
    ref: input,
    "data-agent-input": "",
    rows: 1,
    "aria-label": "Message the agent",
    placeholder: hints[0],
    value: draft,
    readOnly: listening,
    maxLength: 20000,
    onChange: (e) => setDraft(e.target.value),
    onKeyDown,
  };
  return {
    field,
    input,
    draft,
    modes,
    mode,
    pick,
    held,
    voice,
    drop,
    send: () => submit(draft, false),
    message: voice.error ?? (listening ? VOICE_NOTE : ""),
  };
}
