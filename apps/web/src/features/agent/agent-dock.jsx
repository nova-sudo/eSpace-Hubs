"use client";

/**
 * What is inside the dock that opens out of the logo: the conversation so far,
 * scrolling in place, and the input under it. The panel itself (where it sits,
 * how it opens and closes) belongs to the shell's agent-presence.jsx.
 */

import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { PromptBar } from "./prompt-bar";
import { Turn } from "./turn";
import { useAgent } from "./use-agent";

export function AgentDock({ open }) {
  const { hub, turns, latest, busy, asked, say, answer, again, stop, reset } = useAgent();
  const list = useRef(null);
  const latestRef = useRef(null);

  // Each exchange starts at the top of the panel; earlier ones are a scroll up.
  useEffect(() => {
    if (!latest?.id || !latestRef.current) return;
    list.current?.scrollTo({
      top: latestRef.current.offsetTop,
      behavior: asked.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
    });
  }, [latest?.id, asked]);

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
            className={cn("agent-turns relative overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] bg-bg px-3 sm:px-4", turns.length > 1 && "is-long")}
          >
            {turns.map((t) => (
              <div key={t.id} ref={t === latest ? latestRef : undefined} className={cn("py-4", t === latest && turns.length > 1 && "is-latest")}>
                <Turn turn={t} latest={t === latest} onSay={say} onAnswer={answer} onRetry={again} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-end">
            <Button variant="ghost" size="sm" onClick={reset}>
              <Plus size={14} aria-hidden="true" />
              Start over
            </Button>
          </div>
        </>
      ) : null}
      <PromptBar hub={hub} onSend={say} onStop={stop} busy={busy} active={open} starters={!turns.length} placeholder={turns.length ? "Ask something else" : undefined} />
    </>
  );
}
