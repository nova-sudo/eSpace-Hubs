"use client";

/**
 * The home page: a way to talk to the agent, and whatever it brings forward.
 * Each exchange starts at the top of the screen, so the page shows the current
 * answer and not a chat log; earlier ones are above, a scroll away.
 */

import { useCallback, useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { Button, PageContainer } from "@/components/ui";
import { useActiveHubStrict } from "@/features/hubs";
import { answerApproval, resetConversation, retry, send, stop, useConversation } from "./agent-store";
import { spokenText } from "./conversation";
import { PromptBar } from "./prompt-bar";
import { Turn } from "./turn";
import { speak, stopSpeaking } from "./use-voice";

const STARTERS = {
  dev: ["What needs my attention?", "Log my week", "How are my goals?", "Prepare my evidence"],
  manager: ["Who on my team needs me?", "What is waiting on me?", "Assign a goal", "Grade goals"],
};

const COLUMN = "mx-auto w-full max-w-[720px]";

export function AgentHome() {
  const hub = useActiveHubStrict().id;
  const { turns } = useConversation();
  const latest = turns.at(-1);
  const busy = latest?.status === "running";
  const latestRef = useRef(null);
  const asked = useRef(false);

  const say = useCallback(
    (text, voice = false) => {
      stopSpeaking();
      asked.current = true;
      return send(text, { hub, voice });
    },
    [hub],
  );

  useEffect(() => {
    if (!latest?.id) return;
    // A conversation restored from earlier opens where it was left, at its end.
    latestRef.current?.scrollIntoView({
      block: "start",
      behavior: asked.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
    });
  }, [latest?.id]);

  // A spoken question gets a spoken answer, once the whole answer is there.
  const speaking = useRef(null);
  useEffect(() => {
    if (!latest?.voice) return;
    if (busy) speaking.current = latest.id;
    else if (speaking.current === latest.id) {
      speaking.current = null;
      if (latest.status === "waiting") speak(`${spokenText(latest)} Please confirm it on the screen.`);
      else if (latest.status === "done") speak(spokenText(latest));
    }
  }, [busy, latest]);
  useEffect(() => stopSpeaking, []);

  const prompt = (placeholder) => <PromptBar onSend={say} onStop={stop} busy={busy} placeholder={placeholder} />;

  if (turns.length === 0) {
    return (
      <PageContainer className="flex min-h-[calc(100dvh-var(--header-height))] flex-col justify-center pb-[18vh]" innerClassName="flex-none">
        <div className={COLUMN}>
          <h1 className="mb-7 text-center text-[32px] font-extrabold leading-[1.1] tracking-[-0.03em] text-balance sm:text-[40px]">
            What do you need?
          </h1>
          {prompt("Ask, or say what you did")}
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {(STARTERS[hub] ?? []).map((s) => (
              <Button key={s} variant="ghost" size="lg" className="px-4 hover:bg-card" onClick={() => say(s)}>
                {s}
              </Button>
            ))}
          </div>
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
              className={t === latest ? "min-h-[calc(100dvh-var(--header-height)-150px)] scroll-mt-[calc(var(--header-height)+12px)] pb-6" : undefined}
            >
              <Turn
                turn={t}
                latest={t === latest}
                onSay={say}
                onAnswer={(approved) => answerApproval(approved, { hub })}
                onRetry={() => retry({ hub })}
              />
            </div>
          ))}
        </div>
        <div className="sticky bottom-0 z-10 -mx-4 bg-bg px-4 pb-2 pt-3 sm:-mx-8 sm:px-8">
          <div className="mb-2 flex justify-end">
            <Button variant="ghost" size="sm" className="hover:bg-card" onClick={resetConversation}>
              <Plus size={14} aria-hidden="true" />
              Start over
            </Button>
          </div>
          {prompt("Ask something else")}
        </div>
      </div>
    </PageContainer>
  );
}
