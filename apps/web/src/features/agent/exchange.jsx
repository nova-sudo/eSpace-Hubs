"use client";

/**
 * The one exchange the dock shows: the question in small type, the answer, and
 * what the person can answer with. Cards aren't here but on the page, except
 * on a phone (`inDock`).
 *
 * The pieces keep their place in the tree from one exchange to the next, and
 * are hidden, not removed, behind the history list: a card's frame that is
 * mounted again has lost what was typed in it.
 */

import { Fragment, useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { isCard, shownParts } from "./conversation";
import { Approval } from "./approval";
import { Part, TurnStatus } from "./turn";

function Said({ turn }) {
  const words = turn.parts.filter((p) => p.kind === "text" && p.text);
  return (
    <>
      <h2 className="whitespace-pre-wrap text-[12.5px] font-semibold leading-[1.5] text-muted-fg [overflow-wrap:anywhere]">
        <span className="sr-only">You said: </span>
        {turn.text}
      </h2>
      {words.length ? (
        // Never more than this of the window, so an answer can't cover what it is about.
        <div tabIndex={0} role="group" aria-label="The agent's answer" className="flex max-h-[40vh] shrink-0 flex-col gap-3 overflow-y-auto">
          {words.map((p) => (
            <Part key={p.id} part={p} />
          ))}
        </div>
      ) : null}
    </>
  );
}

/** What the person can answer with, and where the answer stands. `small` in a note. */
export function Asks({ turn, latest, small, onSay, onAnswer, onRetry }) {
  const rest = shownParts(turn.parts).filter((p) => !isCard(p) && p.kind !== "arrange" && p.kind !== "text");
  return (
    <>
      {rest.map((p) => (
        <Part key={p.id} part={p} latest={latest} running={turn.status === "running"} small={small} onSay={onSay} />
      ))}
      {turn.status === "waiting" ? <Approval small={small} interrupts={turn.interrupts} onAnswer={onAnswer} /> : null}
      <TurnStatus turn={turn} latest={latest} small={small} onRetry={onRetry} />
    </>
  );
}

export function Exchange({ turn, latest, hidden, inDock, onSay, onAnswer, onRetry }) {
  const root = useRef(null);
  const id = turn?.id;
  useEffect(() => {
    if (id) root.current.scrollTop = 0;
  }, [id]);
  return (
    <article
      ref={root}
      className={cn("agent-exchange flex-col gap-4 *:shrink-0 overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] bg-bg px-4 py-3.5", hidden ? "hidden" : "flex")}
    >
      <Fragment key="said">{turn ? <Said key={id} turn={turn} /> : null}</Fragment>
      <Fragment key="pieces">{inDock}</Fragment>
      <Fragment key="asks">{turn ? <Asks key={id} turn={turn} latest={latest} onSay={onSay} onAnswer={onAnswer} onRetry={onRetry} /> : null}</Fragment>
    </article>
  );
}
