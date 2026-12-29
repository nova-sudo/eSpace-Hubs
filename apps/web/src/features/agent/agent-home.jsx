"use client";

/**
 * The conversation as a whole page: a way to talk to the agent, and whatever
 * it brings forward. Each exchange starts at the top of the screen, so the
 * page shows the current answer and not a chat log; earlier ones are above, a
 * scroll away. The shell's logo stands over the empty page, which has its own
 * input. Once there is something to read the logo steps down into the bar, and
 * the box there is the input.
 */

import { useEffect, useRef } from "react";
import { PageContainer } from "@/components/ui";
import { OpeningBelow, OpeningLine, useOpeningView } from "./opening";
import { setConversationOnPage } from "./presence-flags";
import { PromptBar } from "./prompt-bar";
import { Turn } from "./turn";
import { useAgent } from "./use-agent";

const COLUMN = "mx-auto w-full max-w-[720px]";

export function AgentHome() {
  const { hub, turns, latest, busy, asked, say, answer, again, stop } = useAgent();
  const [news, setNews] = useOpeningView(hub);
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

  if (turns.length === 0) {
    // The logo is in the middle of the window; this starts below it.
    return (
      <PageContainer key="empty" className="pb-6 pt-[calc(50dvh-var(--header-height)+70px)]">
        <div className={COLUMN}>
          <h1 className="mb-5 text-center text-[28px] font-extrabold leading-[1.1] tracking-[-0.03em] text-balance sm:text-[34px]">
            What do you need?
          </h1>
          <OpeningLine view={news} />
          <div
            className="rounded-[24px] border border-field-line bg-card p-3 transition-colors focus-within:border-ink"
            style={{ boxShadow: "var(--shadow-card)" }}
          >
            <PromptBar hub={hub} onSend={say} onStop={stop} busy={busy} autoFocus starters />
          </div>
        </div>
        <OpeningBelow view={news} setView={setNews} onSay={say} />
      </PageContainer>
    );
  }

  // Its own page, not the empty one with other padding: that would still be moving when the answer is scrolled to.
  return (
    <PageContainer key="talk">
      <h1 className="sr-only">Conversation with the agent</h1>
      <div className={COLUMN}>
        <div className="flex flex-col gap-10">
          {turns.map((t) => (
            <div
              key={t.id}
              ref={t === latest ? latestRef : undefined}
              className={t === latest ? "min-h-[calc(100dvh-var(--header-height)-246px)] scroll-mt-[calc(var(--header-height)+12px)] pb-6" : undefined}
            >
              <Turn turn={t} latest={t === latest} onSay={say} onAnswer={answer} onRetry={again} />
            </div>
          ))}
        </div>
      </div>
    </PageContainer>
  );
}
