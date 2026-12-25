"use client";

/**
 * The way to talk to the agent in the middle of the manager's empty home: pick
 * what it is about, then type, or press the microphone and speak. Everywhere
 * else it is the bar's box (box-input.jsx). It draws no surface of its own. The
 * line about a message that has to wait takes the place of the modes, so it
 * doesn't make the box taller.
 */

import { useEffect } from "react";
import { ArrowUp, Mic, Square, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { FOCUS, ModeChips } from "./mode-chips";
import { RoundButton } from "./round-button";
import { STILL, finePointer, usePrompt } from "./use-prompt";

export function PromptBar({ hub, onSend, onStop, busy, autoFocus = false, starters = false }) {
  const { field, input, draft, modes, mode, pick, held, voice, drop, send, message } = usePrompt({ hub, onSend, onStop, busy });
  const { listening } = voice;
  useEffect(() => {
    // A phone's keyboard would cover half the page before anything was asked.
    if (autoFocus && finePointer()) input.current?.focus({ preventScroll: true });
  }, [autoFocus, input]);

  return (
    <div>
      <textarea
        {...field}
        className="block min-h-14 w-full resize-none bg-transparent px-2 py-3.5 text-[18px] font-semibold leading-7 text-fg outline-none placeholder:text-muted-fg focus-visible:outline-none sm:text-[20px]"
      />
      <p role="status" className="sr-only">
        {held ? STILL : ""}
      </p>
      {starters && !draft && mode.starters.length ? (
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
          <RoundButton label="Send" active disabled={!draft.trim()} onClick={send}>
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
