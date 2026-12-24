"use client";

/**
 * What the agent is showing, on the two thirds of the page beside the
 * conversation. It lies over the page: while the person talks to the agent,
 * what the agent brings forward is the page. Where it stands and how it comes
 * and goes belongs to the shell's agent-presence.jsx.
 */

import { useEffect } from "react";
import { isCard, stageTurn } from "./conversation";
import { pickStagedTurn, useStagedTurnId } from "./presence-flags";
import { Part } from "./turn";
import { useAgent } from "./use-agent";

export function AgentStage() {
  const { turns, latest, say } = useAgent();
  const turn = stageTurn(turns, useStagedTurnId());

  // A new exchange shows its own cards, not ones picked from an earlier one.
  useEffect(() => pickStagedTurn(null), [latest?.id]);

  if (!turn) return null;
  return (
    <div className="mx-auto flex w-full max-w-[980px] flex-col gap-5 px-5 py-6 sm:px-8">
      <h2 className="text-[13px] font-semibold text-muted-fg [overflow-wrap:anywhere]">
        <span className="sr-only">Shown for: </span>
        {turn.text}
      </h2>
      {turn.parts.filter(isCard).map((p) => (
        <Part key={p.id} part={p} latest={turn === latest} running={turn.status === "running"} onSay={say} />
      ))}
    </div>
  );
}
