"use client";

/**
 * The way to talk to the agent: pick what it is about, then type, or press the
 * microphone and speak. It draws no surface of its own; the dock and the home
 * page put it on theirs. `active` is false while the dock is closed,
 * `hinting` also while the input is out of sight. `onUndoClear` is there while
 * cleared notes can come back; its line takes the place of the starters, and the
 * line about a message that has to wait takes the place of the modes, so neither
 * makes the box taller.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, CircleDot, Mic, Package, PencilLine, Square, X } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { modesFor } from "./agent-modes";
import { useTypedHint } from "./use-typed-hint";
import { stopSpeaking, useVoice } from "./use-voice";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-card";
/** The root font is 14px, so the 44px steps of the scale are 38.5px: too small for a thumb. */
const PHONE = "max-sm:h-[44px]";
const STILL = "Still answering. Press Enter again when it’s done.";
const CLEARED = "Notes cleared.";
const ICONS = { ask: CircleDot, log: PencilLine, ready: Package };
const TINTS = { sky: "bg-sky text-sky-ink", mint: "bg-mint text-mint-ink", lav: "bg-lav text-lav-ink" };

function RoundButton({ label, active = false, className, children, ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-11 w-11 max-sm:h-[44px] max-sm:w-[44px] shrink-0 items-center justify-center rounded-full transition-[background,opacity,scale] active:scale-95",
        FOCUS,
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

function ModeChips({ modes, mode, onPick }) {
  return (
    <div role="group" aria-label="What is it about" className="flex min-w-0 flex-1 gap-1.5">
      {modes.map((m) => {
        const Icon = ICONS[m.id];
        const on = m.id === mode.id;
        return (
          <button
            key={m.id}
            type="button"
            aria-pressed={on}
            aria-label={m.label}
            title={m.label}
            onClick={() => onPick(m.id)}
            className={cn(
              "inline-flex min-h-11 min-w-11 max-sm:min-h-[44px] max-sm:min-w-[44px] items-center justify-center gap-[7px] whitespace-nowrap rounded-[var(--radius-lg)] px-3 text-[13.5px] font-bold transition-[background,color,scale] active:scale-95",
              FOCUS,
              on ? TINTS[m.tone] : "bg-card-alt text-fg hover:opacity-80",
            )}
          >
            <Icon size={16} aria-hidden="true" className="shrink-0" />
            <span className={on ? undefined : "hidden sm:inline"}>{m.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function PromptBar({ hub, onSend, onStop, busy, active = true, hinting = active, autoFocus = false, starters = false, placeholder, onUndoClear = null }) {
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
  const hints = placeholder && modeId === "ask" ? [placeholder] : [mode.hint, ...mode.starters];
  useTypedHint(input, voice.listening ? ["Listening…"] : hints, hinting);

  const { cancel, listening } = voice;
  const drop = useCallback(() => {
    cancel();
    setDraft("");
  }, [cancel]);

  // A closed dock neither listens nor talks.
  useEffect(() => {
    if (active) return;
    stopSpeaking();
    if (listening) drop();
  }, [active, listening, drop]);

  useEffect(() => {
    if (!busy) setHeld(false);
  }, [busy]);

  // The box grows with its text, up to about six lines.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  useEffect(() => {
    // A phone's keyboard would cover half the page before anything was asked.
    if (autoFocus && window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const pick = (id) => {
    setModeId(id);
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus();
  };

  /** The button goes with the line it is on. On touch the focus isn't moved, or the keyboard would come up. */
  const undoClear = () => {
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
    onUndoClear();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      stopSpeaking();
      // Handled here, so the dock around it stays open.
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

  const message = voice.error ?? (listening ? "Pause to send, Esc to cancel. Some browsers send the audio to their maker to turn it into text." : "");
  return (
    <div>
      <textarea
        ref={input}
        data-agent-input=""
        rows={1}
        aria-label="Message the agent"
        placeholder={hints[0]}
        value={draft}
        readOnly={listening}
        maxLength={20000}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        className="block min-h-14 w-full resize-none bg-transparent px-2 py-3.5 text-[18px] font-semibold leading-7 text-fg outline-none placeholder:text-muted-fg focus-visible:outline-none sm:text-[20px]"
      />
      <p role="status" className="sr-only">
        {held ? STILL : onUndoClear ? CLEARED : ""}
      </p>
      {onUndoClear ? (
        <div className="flex items-center gap-2 px-2">
          <span aria-hidden="true" className="text-[13.5px] font-semibold text-muted-fg">
            {CLEARED}
          </span>
          <Button variant="soft" size="lg" className={PHONE} onClick={undoClear}>
            Undo
          </Button>
        </div>
      ) : starters && !draft && mode.starters.length ? (
        <div className="flex flex-wrap gap-x-1 px-0.5">
          {mode.starters.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSend(s)}
              className={cn("min-h-11 max-sm:min-h-[44px] rounded-[var(--radius-pill)] px-2.5 text-[13.5px] font-semibold text-muted-fg transition-colors hover:text-fg", FOCUS)}
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-2 flex items-center gap-1.5">
        {held ? (
          <p aria-hidden="true" className="min-w-0 flex-1 px-2 text-[13.5px] font-semibold leading-[1.35] text-muted-fg">
            {STILL}
          </p>
        ) : (
          <ModeChips modes={modes} mode={mode} onPick={pick} />
        )}
        {listening ? (
          <RoundButton label="Cancel" onClick={drop}>
            <X size={18} aria-hidden="true" />
          </RoundButton>
        ) : null}
        {voice.supported && !busy ? (
          <RoundButton
            label={listening ? "Stop listening and send" : "Speak"}
            aria-pressed={listening}
            active={listening}
            className={listening ? "motion-safe:animate-pulse" : undefined}
            onClick={listening ? voice.finish : voice.start}
          >
            <Mic size={18} aria-hidden="true" />
          </RoundButton>
        ) : null}
        {busy ? (
          <RoundButton label="Stop" active onClick={onStop}>
            <Square size={14} fill="currentColor" aria-hidden="true" />
          </RoundButton>
        ) : listening ? null : (
          <RoundButton label="Send" active disabled={!draft.trim()} onClick={() => submit(draft, false)}>
            <ArrowUp size={18} aria-hidden="true" />
          </RoundButton>
        )}
      </div>
      <p role="status" className={message ? "mt-2 px-2 text-[12.5px] text-muted-fg" : undefined}>
        {message}
      </p>
    </div>
  );
}
