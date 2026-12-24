"use client";

/**
 * The one exchange the dock shows: the question in small type, the answer, and
 * what the person can answer with. Cards aren't here but on the page, except
 * on a phone (`inDock`).
 */

import { isCard, shownParts } from "./conversation";
import { Approval } from "./approval";
import { Part, TurnStatus } from "./turn";

export function Exchange({ turn, latest, inDock, onSay, onAnswer, onRetry }) {
  const parts = shownParts(turn.parts).filter((p) => !isCard(p) && p.kind !== "arrange");
  const words = parts.filter((p) => p.kind === "text" && p.text);
  const rest = parts.filter((p) => p.kind !== "text");
  const running = turn.status === "running";
  return (
    <article className="agent-exchange flex flex-col gap-4 overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] bg-bg px-4 py-3.5">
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
      {inDock}
      {rest.map((p) => (
        <Part key={p.id} part={p} latest={latest} running={running} onSay={onSay} />
      ))}
      {turn.status === "waiting" ? <Approval interrupts={turn.interrupts} onAnswer={onAnswer} /> : null}
      <TurnStatus turn={turn} latest={latest} onRetry={onRetry} />
    </article>
  );
}
