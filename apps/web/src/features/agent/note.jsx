"use client";

/**
 * One sticky note: a question with its reply under it. Only the picked one
 * shows the whole reply and what the person can answer with; the others are
 * one press to pick them.
 */

import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { AgentText } from "./agent-text";
import { spokenText } from "./conversation";
import { Asks } from "./exchange";
import { noteTint } from "./note-tint";
import { NOTE_H } from "./notes-layout";

export { tintOf } from "./note-tint";

const LINES = { error: "Something went wrong.", stopped: "Stopped.", running: "Working…" };

/** The first lines of a note that isn't picked. */
const preview = (turn) => (turn.status === "error" ? LINES.error : spokenText(turn) || LINES[turn.status] || "The answer is on the page.");

/** `tint` is the colour it has as an answer; one that needs the person or failed shows that instead. */
export function Note({ turn, tint, picked, latest, locked, maxHeight, onPick, onClose, onSay, onAnswer, onRetry }) {
  const tone = noteTint(turn.status, tint);
  const busy = turn.status === "running" || turn.status === "waiting";
  const words = turn.parts.filter((p) => p.kind === "text" && p.text);
  return (
    <article
      className={cn(
        "agent-note relative flex flex-col gap-1.5 overflow-hidden rounded-[var(--radius-lg)] p-3 shadow-[var(--shadow-card)]",
        picked && "outline-2 -outline-offset-2 outline-ink",
      )}
      style={{ "--note": `var(--${tone})`, "--note-ink": `var(--${tone}-ink)`, maxHeight: picked ? maxHeight : NOTE_H }}
    >
      <div className="flex shrink-0 items-start gap-1.5">
        <button
          type="button"
          data-note-pick={turn.id}
          aria-pressed={picked}
          aria-disabled={(locked && !picked) || undefined}
          onClick={onPick}
          className={cn(
            "min-w-0 flex-1 text-left text-[13px] font-bold leading-[1.35] outline-none [overflow-wrap:anywhere]",
            // The whole note is the button until it is picked.
            !picked && "after:absolute after:inset-0 after:content-['']",
            locked && !picked && "cursor-default",
          )}
        >
          {/* A long question scrolls by itself, so it can't push its reply off the note. */}
          <span className={picked ? "block max-h-[88px] overflow-y-auto [scrollbar-width:thin]" : "line-clamp-2"}>{turn.text}</span>
        </button>
        {busy ? null : (
          <button
            type="button"
            aria-label={`Close note: ${turn.text}`}
            title="Close note"
            onClick={onClose}
            className="relative z-[1] -mr-1.5 -mt-1.5 grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-card max-sm:-mb-2 max-sm:-mr-3 max-sm:-mt-3 max-sm:h-[44px] max-sm:w-[44px] focus-visible:outline-2 focus-visible:outline-ink"
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      {picked ? (
        <div tabIndex={0} role="group" aria-label="The agent's answer" className="flex min-h-0 flex-col gap-3 *:shrink-0 overflow-y-auto overscroll-contain outline-none [scrollbar-width:thin] focus-visible:outline-2 focus-visible:outline-ink">
          {words.map((p) => (
            <AgentText key={p.id} text={p.text} className="gap-2 text-[13px] leading-[1.5]" />
          ))}
          <Asks turn={turn} latest={latest} small onSay={onSay} onAnswer={onAnswer} onRetry={onRetry} />
        </div>
      ) : (
        <p className="line-clamp-4 text-[12.5px] leading-[1.45] [overflow-wrap:anywhere]">{preview(turn)}</p>
      )}
    </article>
  );
}
