"use client";

/**
 * What is inside the dock that opens out of the logo: the conversation so far,
 * scrolling in place, and the input under it. The panel itself (where it sits,
 * how it opens and closes) belongs to the shell's agent-presence.jsx.
 *
 * `split`: the panel is the left third of the page and the cards are shown
 * beside it (agent-stage.jsx), so here they are left out of the exchanges.
 */

import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { stageTurn } from "./conversation";
import { pickStagedTurn, useStagedTurnId } from "./presence-flags";
import { PromptBar } from "./prompt-bar";
import { Turn } from "./turn";
import { useAgent } from "./use-agent";

export function AgentDock({ open, split = false }) {
  const { hub, turns, latest, busy, asked, say, answer, again, stop, reset } = useAgent();
  const list = useRef(null);
  const latestRef = useRef(null);
  const staged = stageTurn(turns, useStagedTurnId());

  // Each exchange starts at the top of the panel; earlier ones are a scroll up.
  useEffect(() => {
    if (!latest?.id || !latestRef.current) return;
    list.current?.scrollTo({
      top: latestRef.current.offsetTop,
      behavior: asked.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
    });
  }, [latest?.id, asked, split]);

  const startOver = (
    <div className={cn("flex justify-end", split ? "min-h-[76px] items-center" : "mt-1")}>
      <Button variant="ghost" size="sm" onClick={reset}>
        <Plus size={14} aria-hidden="true" />
        Start over
      </Button>
    </div>
  );

  return (
    <>
      {turns.length ? (
        <>
          {/* Cards in the conversation are white on the page; here the well behind them is the page's grey. */}
          <div
            ref={list}
            tabIndex={0}
            role="group"
            aria-label="Conversation with the agent"
            className={cn(
              "relative overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] bg-bg px-3 sm:px-4",
              split ? "min-h-0 flex-1" : "agent-turns",
              !split && turns.length > 1 && "is-long",
            )}
          >
            {turns.map((t) => (
              <div key={t.id} ref={t === latest ? latestRef : undefined} className={cn("py-4", !split && t === latest && turns.length > 1 && "is-latest")}>
                <Turn
                  turn={t}
                  latest={t === latest}
                  onSay={say}
                  onAnswer={answer}
                  onRetry={again}
                  aside={split}
                  staged={t === staged}
                  onStage={() => pickStagedTurn(t.id)}
                />
              </div>
            ))}
          </div>
          {split ? null : startOver}
        </>
      ) : null}
      <PromptBar hub={hub} onSend={say} onStop={stop} busy={busy} active={open} starters={!turns.length} placeholder={turns.length ? "Ask something else" : undefined} />
      {/* The logo stands at the left end of this row. */}
      {split ? startOver : null}
    </>
  );
}
