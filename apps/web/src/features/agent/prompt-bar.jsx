"use client";

/** The way to talk to the agent: type, or press the microphone and speak. */

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Mic, Square } from "lucide-react";
import { cn } from "@/lib/cn";
import { stopSpeaking, useVoice } from "./use-voice";

function RoundButton({ label, active = false, className, children, ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-card",
        "disabled:cursor-not-allowed disabled:opacity-40",
        active ? "bg-ink text-ink-on" : "bg-card-alt text-fg hover:opacity-80",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function PromptBar({ onSend, onStop, busy, placeholder }) {
  const [draft, setDraft] = useState("");
  const input = useRef(null);

  const submit = useCallback(
    (text, voice) => {
      if (onSend(text, voice)) setDraft("");
    },
    [onSend],
  );
  const voice = useVoice({ onWords: setDraft, onDone: (text) => submit(text, true) });

  // The box grows with its text, up to about six lines.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  useEffect(() => {
    // A phone's keyboard would cover half the page before anything was asked.
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus();
    const onKey = (e) => {
      const typing = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]");
      if (e.key !== "/" || typing || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      stopSpeaking();
      if (voice.listening) {
        voice.cancel();
        setDraft("");
      } else if (busy) onStop();
    }
    // `isComposing`: Enter picks a word in Arabic, Japanese and other input methods.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (voice.listening) voice.finish();
      else submit(draft, false);
    }
  };

  return (
    <div>
      <div
        className="flex items-end gap-2 rounded-[28px] border border-field-line bg-card p-2 focus-within:ring-2 focus-within:ring-ink"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <textarea
          ref={input}
          rows={1}
          aria-label="Message the agent"
          placeholder={voice.listening ? "Listening…" : placeholder}
          value={draft}
          readOnly={voice.listening}
          maxLength={20000}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          className="min-h-11 flex-1 resize-none bg-transparent py-2.5 pl-3.5 text-[16px] leading-6 text-fg outline-none placeholder:text-dim-fg"
        />
        {voice.supported && !busy ? (
          <RoundButton
            label={voice.listening ? "Stop listening and send" : "Speak"}
            aria-pressed={voice.listening}
            active={voice.listening}
            className={voice.listening ? "motion-safe:animate-pulse" : undefined}
            onClick={voice.listening ? voice.finish : voice.start}
          >
            <Mic size={18} aria-hidden="true" />
          </RoundButton>
        ) : null}
        {busy ? (
          <RoundButton label="Stop" active onClick={onStop}>
            <Square size={14} fill="currentColor" aria-hidden="true" />
          </RoundButton>
        ) : voice.listening ? null : (
          <RoundButton label="Send" active disabled={!draft.trim()} onClick={() => submit(draft, false)}>
            <ArrowUp size={18} aria-hidden="true" />
          </RoundButton>
        )}
      </div>
      <p role="status" className="mt-2 min-h-5 text-center text-[12.5px] text-muted-fg">
        {voice.error ?? (voice.listening ? "Pause to send, Esc to cancel. Some browsers send the audio to their maker to turn it into text." : "")}
      </p>
    </div>
  );
}
