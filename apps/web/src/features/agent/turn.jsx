"use client";

/** One exchange as part of a conversation page: what the person said, and what the agent brought back. */

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, Loader } from "@/components/ui";
import { pageFor } from "@/components/shell/nav-items";
import { useActiveHub } from "@/features/hubs";
import { AgentText } from "./agent-text";
import { AgentView } from "./agent-view";
import { Approval } from "./approval";
import { CardFrame } from "./card-frame";
import { currentStep, shownParts } from "./conversation";

const CHOICE =
  "min-h-11 max-sm:min-h-[44px] rounded-[var(--radius-pill)] bg-card px-5 py-2.5 text-left text-[14px] font-semibold text-fg transition-opacity hover:opacity-80 disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink";

function Choices({ content, onSay, disabled, small }) {
  return (
    <div>
      {content.question ? <p className={cn("mb-3 leading-[1.6]", small ? "text-[13.5px]" : "text-[16px]")}>{content.question}</p> : null}
      <div className="flex flex-wrap gap-2">
        {content.options.map((o, i) => (
          <button key={i} type="button" disabled={disabled} className={cn(CHOICE, small && "px-4 py-2 text-[13px]")} onClick={() => onSay(o.message ?? o.label)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Links that have taken the person along. One drawn again, on a note or in the dock, doesn't do it twice. */
const gone = new Set();

function PageLink({ id, content, fresh, small }) {
  const router = useRouter();
  const page = pageFor(useActiveHub(), content.page);
  const href = page && (content.do === "send_review" && content.page === "evidence" ? `${page.href}?submit=1` : page.href);
  // Go there once, as it arrives; coming back to this conversation stays here.
  const go = useRef(fresh && content.go);
  useEffect(() => {
    if (!go.current || !href || gone.has(id)) return;
    go.current = false;
    gone.add(id);
    router.push(href);
  }, [id, href, router]);
  if (!page) return null;
  return (
    <Link
      href={href}
      className={cn("flex min-h-11 max-sm:min-h-[44px] items-center gap-4 rounded-[var(--radius-xl)] bg-card px-6 py-4 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink", small && "gap-2 rounded-[var(--radius-md)] px-3 py-2.5")}
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <span className="min-w-0 flex-1">
        <span className={cn("block font-bold", small ? "text-[13px]" : "text-[15px]")}>{page.label}</span>
        <span className={cn("block text-muted-fg", small ? "text-[12.5px] leading-[1.4]" : "text-[13px]")}>{content.reason}</span>
      </span>
      <ArrowRight size={small ? 15 : 18} aria-hidden="true" className="shrink-0" />
    </Link>
  );
}

export function Part({ part, latest, running, small, onSay }) {
  switch (part.kind) {
    case "text":
      return <AgentText text={part.text} />;
    case "mcp-apps":
      return <CardFrame id={part.id} content={part.content} onSay={onSay} />;
    case "view":
      return <AgentView content={part.content} onSay={onSay} disabled={running} />;
    case "choices":
      return <Choices content={part.content} onSay={onSay} disabled={!latest || running} small={small} />;
    case "page":
      return <PageLink id={part.id} content={part.content} fresh={latest && running} small={small} />;
    default:
      return null;
  }
}

/** Where the answer stands: the step the agent is on, stopped, or failed. */
export function TurnStatus({ turn, latest, small, onRetry }) {
  const running = turn.status === "running";
  const step = currentStep(turn);
  const writing = turn.parts.at(-1)?.kind === "text";
  return (
    <>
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
        <div role="alert" className={cn("flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] bg-peach px-4 py-3 text-[14px] text-peach-ink", small && "flex-col items-start gap-2 p-0 text-[13px]")}>
          <span className="min-w-0 flex-1">{turn.error}</span>
          {latest ? (
            <Button size="sm" variant="soft" className="max-sm:h-[44px]" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function Turn({ turn, latest, onSay, onAnswer, onRetry }) {
  return (
    <article className="flex flex-col gap-5">
      <h2 className="self-end whitespace-pre-wrap rounded-[var(--radius-xl)] bg-ink px-5 py-3 text-[15px] font-semibold leading-[1.5] text-ink-on [overflow-wrap:anywhere] sm:max-w-[80%]">
        <span className="sr-only">You said: </span>
        {turn.text}
      </h2>
      {shownParts(turn.parts).map((p) => (
        <Part key={p.id} part={p} latest={latest} running={turn.status === "running"} onSay={onSay} />
      ))}
      {turn.status === "waiting" ? <Approval interrupts={turn.interrupts} onAnswer={onAnswer} /> : null}
      <TurnStatus turn={turn} latest={latest} onRetry={onRetry} />
    </article>
  );
}
