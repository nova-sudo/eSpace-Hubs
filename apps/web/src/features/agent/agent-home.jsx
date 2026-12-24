"use client";

/**
 * The conversation as a whole page: a way to talk to the agent, and whatever
 * it brings forward. Each exchange starts at the top of the screen, so the
 * page shows the current answer and not a chat log; earlier ones are above, a
 * scroll away. The shell's logo stands over the empty page, and steps aside
 * into the corner once there is something to read.
 */

import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { Button, PageContainer } from "@/components/ui";
import { setConversationOnPage } from "./presence-flags";
import { PromptBar } from "./prompt-bar";
import { Turn } from "./turn";
import { useAgent } from "./use-agent";

const COLUMN = "mx-auto w-full max-w-[720px]";

export function AgentHome() {
  const { hub, turns, latest, busy, asked, say, answer, again, stop, reset } = useAgent();
  const latestRef = useRef(null);

  useEffect(() => {
    setConversationOnPage(true);
    return () => setConversationOnPage(false);
  }, []);

  useEffect(() => {
    if (!latest?.id) return;
    // A conversation restored from earlier opens where it was left, at its end.
    latestRef.current?.scrollIntoView({
      block: "start",
      behavior: asked.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
    });
  }, [latest?.id, asked]);

  const prompt = (
    <div
      className="rounded-[24px] border border-field-line bg-card p-3 transition-colors focus-within:border-ink"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <PromptBar
        hub={hub}
        onSend={say}
        onStop={stop}
        busy={busy}
        autoFocus
        starters={!turns.length}
        placeholder={turns.length ? "Ask something else" : undefined}
      />
    </div>
  );

  if (turns.length === 0) {
    // The logo is centred 30px under the middle of the window; this starts below it.
    return (
      <PageContainer className="pb-6 pt-[calc(50dvh+28px)]">
        <div className={COLUMN}>
          <h1 className="mb-5 text-center text-[28px] font-extrabold leading-[1.1] tracking-[-0.03em] text-balance sm:text-[34px]">
            What do you need?
          </h1>
          {prompt}
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer className="pb-0">
      <h1 className="sr-only">Conversation with the agent</h1>
      <div className={COLUMN}>
        <div className="flex flex-col gap-10">
          {turns.map((t) => (
            <div
              key={t.id}
              ref={t === latest ? latestRef : undefined}
              className={t === latest ? "min-h-[calc(100dvh-var(--header-height)-230px)] scroll-mt-[calc(var(--header-height)+12px)] pb-6" : undefined}
            >
              <Turn turn={t} latest={t === latest} onSay={say} onAnswer={answer} onRetry={again} />
            </div>
          ))}
        </div>
        <div className="sticky bottom-0 z-10 -mx-4 bg-bg px-4 pt-3 sm:-mx-8 sm:px-8">
          {prompt}
          {/* On a narrow screen the logo sits at the left end of this row. */}
          <div className="flex min-h-15 items-center justify-end">
            <Button variant="ghost" size="lg" className="px-4 hover:bg-card" onClick={reset}>
              <Plus size={14} aria-hidden="true" />
              Start over
            </Button>
          </div>
        </div>
      </div>
    </PageContainer>
  );
}
