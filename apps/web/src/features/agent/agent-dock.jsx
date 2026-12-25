"use client";

/**
 * What is inside the dock that opens out of the logo: the current exchange,
 * what can be done with the thing the agent put on the page, and the input.
 * It isn't a chat log: earlier questions are behind the history button.
 *
 * The panel itself (where it sits, how it opens and closes) and everything on
 * the page belong to the shell's agent-presence.jsx, which hands over
 *   suggestion  a move waiting: `{ ready, saving, onUndo, onKeep }`, or null
 *   onPutBack   gives the page back, or null when nothing is showing
 *   notice      a line about what just happened to a suggestion
 *   tucked      it is only a bar: `{ label(turn), onOpen }` of the button that opens it, or null
 *   inDock      the pieces, where the page has no room for them
 *   notes       the page draws the questions and replies (AgentNotes): "drawn", or "shown" once it has some
 */

import { useCallback, useRef, useState } from "react";
import { ChevronUp, History } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { pickTurn } from "./agent-store";
import { shownExchange } from "./conversation";
import { Exchange } from "./exchange";
import { HistoryList } from "./history-list";
import { useShownExchangeId } from "./presence-flags";
import { PromptBar } from "./prompt-bar";
import { useAgent } from "./use-agent";

/** The root font is 14px, so the lg button is 38.5px: too small for a thumb. */
const PHONE = "max-sm:h-[44px]";

export function AgentDock({ open, tucked = null, suggestion = null, onPutBack = null, notice = null, inDock = null, notes = null }) {
  const { hub, turns, latest, busy, say, answer, again, stop, reset, clear, cleared, undoClear } = useAgent();
  const [listingWanted, setListing] = useState(false);
  const listing = listingWanted && !tucked && !notes;
  const shown = shownExchange(turns, useShownExchangeId());
  const opener = useRef(null);
  // The picked row goes with the list, so the focus goes back to what opened it.
  const closeList = useCallback(() => {
    setListing(false);
    opener.current?.focus({ preventScroll: true });
  }, []);

  const pick = (turn) => {
    closeList();
    if (turn.id === shown?.id) return;
    pickTurn(turn);
  };
  const startOver = () => {
    closeList();
    reset();
  };
  const ask = (...args) => {
    const sent = say(...args);
    if (sent) setListing(false);
    return sent;
  };

  return (
    <>
      {listing ? (
        <HistoryList turns={turns} shownId={shown?.id} disabled={busy} onPick={pick} onStartOver={startOver} onClose={closeList} />
      ) : null}
      {/* Tucked, everything is hidden and not removed: a half-typed message or form is still there. */}
      {(shown && !notes) || inDock ? (
        <Exchange turn={notes ? null : shown} latest={shown === latest} hidden={listing || tucked} inDock={inDock} onSay={ask} onAnswer={answer} onRetry={again} />
      ) : null}
      {turns.length || onPutBack ? (
        <div className={cn("flex min-h-11 flex-wrap items-center gap-1.5 sm:gap-2", !tucked && "mt-2")}>
          {/* The logo stands here while something is on the page (agent-presence.jsx). */}
          {onPutBack || notes === "shown" ? <span data-logo-slot="" aria-hidden="true" className="h-[52px] w-[52px] shrink-0" /> : null}
          {suggestion ? (
            <>
              {/* Two short lines on a phone, so the row stays one row. */}
              <span className="text-[13.5px] font-bold leading-[1.25] max-sm:w-[68px]">Not saved yet</span>
              <Button variant="soft" size="lg" className={cn(PHONE, "max-sm:px-3")} disabled={suggestion.saving} onClick={suggestion.onUndo}>
                Undo
              </Button>
              <Button size="lg" className={cn(PHONE, "max-sm:px-3")} disabled={!suggestion.ready || suggestion.saving} onClick={suggestion.onKeep}>
                {suggestion.saving ? "Saving…" : "Keep"}
              </Button>
            </>
          ) : onPutBack ? (
            <Button variant="soft" size="lg" className={PHONE} onClick={onPutBack}>
              Put it back
            </Button>
          ) : null}
          <p role="status" className={cn("min-w-0 text-[13px] text-muted-fg", !(tucked && !notice) && "flex-1", notice && "max-sm:order-last max-sm:basis-full")}>
            {notice}
          </p>
          {tucked ? (
            <Button variant="ghost" size="lg" aria-keyshortcuts="/" className={cn(PHONE, "max-sm:ml-auto max-sm:min-w-[44px] max-sm:px-3")} onClick={tucked.onOpen}>
              <ChevronUp size={16} aria-hidden="true" />
              {/* Beside Undo and Keep a phone has no room for the words. */}
              <span className={suggestion ? "sr-only sm:not-sr-only" : undefined}>{tucked.label(shown)}</span>
              <kbd aria-hidden="true" className="hidden h-6 w-6 place-items-center rounded-[8px] bg-card-alt font-sans text-[13px] font-bold text-muted-fg pointer-fine:sm:grid">
                /
              </kbd>
            </Button>
          ) : turns.length && notes ? (
            // On a phone it waits until the suggested date is settled: there is no room for both.
            <Button variant="ghost" size="lg" className={cn(PHONE, "max-sm:ml-auto max-sm:px-3", suggestion && "max-sm:hidden")} onClick={clear}>
              Clear notes
            </Button>
          ) : turns.length ? (
            <Button ref={opener} variant="ghost" size="lg" className={cn(PHONE, "max-sm:ml-auto max-sm:px-3")} aria-expanded={listing} onClick={() => setListing((v) => !v)}>
              <History size={16} aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Earlier</span>
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className={tucked ? "hidden" : "contents"}>
        <PromptBar hub={hub} onSend={ask} onStop={stop} busy={busy} active={open} hinting={open && !tucked} starters={!turns.length} placeholder={turns.length ? "Ask something else" : undefined} onUndoClear={cleared ? undoClear : null} />
      </div>
    </>
  );
}
