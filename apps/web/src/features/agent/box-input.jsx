"use client";

/**
 * Inside the open box: the field, and the one or two things that can be done
 * now. The field is always there, so a draft and the focus survive whatever
 * the box is saying; news stands in its placeholder until something is typed.
 */

import { ArrowUp, Mic, Square, X } from "lucide-react";
import { Button } from "@/components/ui";
import { RoundButton } from "./round-button";

const SAY = "h-[44px] shrink-0 px-4 text-[14px] font-bold";

function Bars() {
  return (
    <span aria-hidden="true" className="agent-bars">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

function Doing({ prompt, tone, busy, onStop, onRetry, onAnswer, suggestion }) {
  const { voice, drop, draft, send } = prompt;
  if (tone === "hear") {
    return (
      <>
        <RoundButton label="Cancel" onClick={drop}>
          <X size={18} aria-hidden="true" />
        </RoundButton>
        <RoundButton label="Stop listening and send" active onClick={voice.finish}>
          <ArrowUp size={18} aria-hidden="true" />
        </RoundButton>
      </>
    );
  }
  if (busy) {
    return (
      <RoundButton label="Stop" active onClick={onStop}>
        <Square size={14} fill="currentColor" aria-hidden="true" />
      </RoundButton>
    );
  }
  if (tone === "yes" && suggestion) {
    return (
      <>
        <Button variant="soft" className={SAY} disabled={suggestion.saving} onClick={suggestion.onUndo}>
          Undo
        </Button>
        <Button className={SAY} disabled={!suggestion.ready || suggestion.saving} onClick={suggestion.onKeep}>
          {suggestion.saving ? "Saving…" : "Keep"}
        </Button>
      </>
    );
  }
  if (tone === "yes" && onAnswer) {
    return (
      <>
        <Button variant="soft" className={SAY} onClick={() => onAnswer(false)}>
          Not now
        </Button>
        <Button className={SAY} onClick={() => onAnswer(true)}>
          Yes
        </Button>
      </>
    );
  }
  if (tone === "fail") {
    return (
      <Button className={SAY} onClick={onRetry}>
        Try again
      </Button>
    );
  }
  return (
    <>
      {voice.supported ? (
        <RoundButton label="Speak" onClick={voice.start}>
          <Mic size={18} aria-hidden="true" />
        </RoundButton>
      ) : null}
      <RoundButton label="Send" active disabled={!draft.trim()} onClick={send}>
        <ArrowUp size={18} aria-hidden="true" />
      </RoundButton>
    </>
  );
}

export function BoxInput({ inert, onFocus, ...doing }) {
  const { prompt, tone } = doing;
  return (
    <div className="agent-say" inert={inert}>
      {tone === "hear" ? <Bars /> : null}
      <textarea
        {...prompt.field}
        onFocus={onFocus}
        className="block max-h-[164px] min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[16px] font-bold leading-6 tracking-[-0.01em] text-fg outline-none [scrollbar-width:none] focus-visible:outline-none"
      />
      <Doing {...doing} />
    </div>
  );
}
