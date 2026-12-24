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
 *   inDock      the pieces, where the page has no room for them
 */

import { useCallback, useRef, useState } from "react";
import { History } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { applyArrangement, getArrangement } from "@/lib/arrangement";
import { replayTurn, shownExchange } from "./conversation";
import { Exchange } from "./exchange";
import { HistoryList } from "./history-list";
import { showExchange, useShownExchangeId } from "./presence-flags";
import { PromptBar } from "./prompt-bar";
import { useAgent } from "./use-agent";

export function AgentDock({ open, suggestion = null, onPutBack = null, notice = null, inDock = null }) {
  const { hub, turns, latest, busy, say, answer, again, stop, reset } = useAgent();
  const [listing, setListing] = useState(false);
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
    const waiting = getArrangement().suggestion;
    showExchange(turn.id);
    applyArrangement(() => ({ ...replayTurn(turn), notice: waiting?.status === "waiting" ? { dropped: waiting.to } : null }));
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
      ) : shown ? (
        <Exchange key={shown.id} turn={shown} latest={shown === latest} inDock={inDock} onSay={ask} onAnswer={answer} onRetry={again} />
      ) : inDock ? (
        <div className="agent-exchange overflow-y-auto rounded-[var(--radius-lg)] bg-bg p-3">{inDock}</div>
      ) : null}
      {turns.length || onPutBack ? (
        <div className="mt-2 flex min-h-11 flex-wrap items-center gap-1.5 sm:gap-2">
          {/* The logo stands here while something is on the page (agent-presence.jsx). */}
          {onPutBack ? <span data-logo-slot="" aria-hidden="true" className="h-[52px] w-[52px] shrink-0" /> : null}
          {suggestion ? (
            <>
              {/* Two short lines on a phone, so the row stays one row. */}
              <span className="text-[13.5px] font-bold leading-[1.25] max-sm:w-[58px]">Not saved yet</span>
              <Button variant="soft" size="lg" disabled={suggestion.saving} onClick={suggestion.onUndo}>
                Undo
              </Button>
              <Button size="lg" disabled={!suggestion.ready || suggestion.saving} onClick={suggestion.onKeep}>
                {suggestion.saving ? "Saving…" : "Keep"}
              </Button>
            </>
          ) : onPutBack ? (
            <Button variant="soft" size="lg" onClick={onPutBack}>
              Put it back
            </Button>
          ) : null}
          <p role="status" className={cn("min-w-0 flex-1 text-[13px] text-muted-fg", notice && "max-sm:order-last max-sm:basis-full")}>
            {notice}
          </p>
          {turns.length ? (
            <Button ref={opener} variant="ghost" size="lg" className="max-sm:ml-auto max-sm:px-3" aria-expanded={listing} onClick={() => setListing((v) => !v)}>
              <History size={16} aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Earlier</span>
            </Button>
          ) : null}
        </div>
      ) : null}
      <PromptBar hub={hub} onSend={ask} onStop={stop} busy={busy} active={open} starters={!turns.length} placeholder={turns.length ? "Ask something else" : undefined} />
    </>
  );
}
