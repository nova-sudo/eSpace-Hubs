"use client";

/** One exchange: what the person said, and what the agent brought back. */

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Button, Loader } from "@/components/ui";
import { pageFor } from "@/components/shell/nav-items";
import { useActiveHub } from "@/features/hubs";
import { AgentText } from "./agent-text";
import { AgentView } from "./agent-view";
import { Approval } from "./approval";
import { CardFrame } from "./card-frame";
import { currentStep, isCard, shownParts } from "./conversation";

const CHOICE =
  "min-h-11 rounded-[var(--radius-pill)] bg-card px-5 py-2.5 text-left text-[14px] font-semibold text-fg transition-opacity hover:opacity-80 disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink";

function Choices({ content, onSay, disabled }) {
  return (
    <div>
      {content.question ? <p className="mb-3 text-[16px] leading-[1.6]">{content.question}</p> : null}
      <div className="flex flex-wrap gap-2">
        {content.options.map((o, i) => (
          <button key={i} type="button" disabled={disabled} className={CHOICE} onClick={() => onSay(o.message ?? o.label)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function PageLink({ content, fresh }) {
  const router = useRouter();
  const page = pageFor(useActiveHub(), content.page);
  const href = page?.href;
  // Go there once, as it arrives; coming back to this conversation stays here.
  const go = useRef(fresh && content.go);
  useEffect(() => {
    if (!go.current || !href) return;
    go.current = false;
    router.push(href);
  }, [href, router]);
  if (!page) return null;
  return (
    <Link
      href={href}
      className="flex min-h-11 items-center gap-4 rounded-[var(--radius-xl)] bg-card px-6 py-4 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">{page.label}</span>
        <span className="block text-[13px] text-muted-fg">{content.reason}</span>
      </span>
      <ArrowRight size={18} aria-hidden="true" className="shrink-0" />
    </Link>
  );
}

export function Part({ part, latest, running, onSay }) {
  switch (part.kind) {
    case "text":
      return <AgentText text={part.text} />;
    case "mcp-apps":
      return <CardFrame id={part.id} content={part.content} onSay={onSay} />;
    case "view":
      return <AgentView content={part.content} onSay={onSay} disabled={running} />;
    case "choices":
      return <Choices content={part.content} onSay={onSay} disabled={!latest || running} />;
    case "page":
      return <PageLink content={part.content} fresh={latest && running} />;
    default:
      return null;
  }
}

/**
 * `aside`: the cards are shown beside the conversation and not in it. Then
 * `staged` says this exchange's cards are the ones showing, and `onStage`
 * brings them back.
 */
export function Turn({ turn, latest, onSay, onAnswer, onRetry, aside = false, staged = false, onStage }) {
  const running = turn.status === "running";
  const step = currentStep(turn);
  const writing = turn.parts.at(-1)?.kind === "text";
  return (
    <article className="flex flex-col gap-5">
      <h2 className="self-end whitespace-pre-wrap rounded-[var(--radius-xl)] bg-ink px-5 py-3 text-[15px] font-semibold leading-[1.5] text-ink-on [overflow-wrap:anywhere] sm:max-w-[80%]">
        <span className="sr-only">You said: </span>
        {turn.text}
      </h2>
      {shownParts(turn.parts)
        .filter((p) => !aside || !isCard(p))
        .map((p) => (
          <Part key={p.id} part={p} latest={latest} running={running} onSay={onSay} />
        ))}
      {aside && turn.parts.some(isCard) ? (
        <Button variant={staged ? "tint" : "soft"} tone="sky" size="sm" className="self-start" aria-pressed={staged} onClick={onStage}>
          {staged ? "Showing beside" : "Show this again"}
          <ArrowRight size={13} aria-hidden="true" />
        </Button>
      ) : null}
      {turn.status === "waiting" ? <Approval interrupts={turn.interrupts} onAnswer={onAnswer} /> : null}
      <div role="status" className="empty:hidden">
        {running && !writing ? (
          <span className="flex items-center gap-2.5 text-[14px] text-muted-fg">
            <Loader />
            {step ?? "Thinking"}
          </span>
        ) : null}
        {turn.status === "stopped" ? <span className="text-[13px] text-muted-fg">Stopped.</span> : null}
      </div>
      {turn.status === "error" ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] bg-peach px-4 py-3 text-[14px] text-peach-ink">
          <span className="min-w-0 flex-1">{turn.error}</span>
          {latest ? (
            <Button size="sm" variant="soft" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
