"use client";

/**
 * What the agent's answer puts above the folded timeline: a line for each goal
 * in focus, then its pieces at full width. The plan actions among them are the
 * timeline's own cards.
 */

import Link from "next/link";
import { Flown } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { getPieceRenderer } from "@/lib/arrangement";
import { planCounts } from "./plan-view";
import { useGoal } from "./use-goal";

export function PlanAnswer({ goals, focus, pieces }) {
  const Piece = getPieceRenderer();
  return (
    <>
      {focus.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {focus.map((id) => (
            <GoalLine key={id} goalId={id} planned={goals.find((g) => g.goalId === id)} />
          ))}
        </div>
      ) : null}
      {/* Its own container: a goal line coming or going must not move a card's frame. */}
      <div className="flex flex-col gap-4 empty:hidden">
        {pieces.map((p) => (
          <Flown key={p.key}>{Piece ? <Piece piece={p} /> : null}</Flown>
        ))}
      </div>
    </>
  );
}

function leftLine(planned) {
  if (!planned || planned.actions.length === 0) return "This goal has no actions in your plan.";
  const { done, total } = planCounts([planned]);
  const left = total - done;
  return [left === 0 ? "Nothing left to do" : `${left} ${left === 1 ? "action" : "actions"} left`, done > 0 ? `${done} done` : null].filter(Boolean).join(" · ");
}

function GoalLine({ goalId, planned }) {
  const link = useHubLink();
  const { goal, ready } = useGoal(goalId);
  const title = goal?.title ?? planned?.title;
  if (!title) return ready ? <p className="px-1 text-[13.5px] text-muted-fg">This goal is no longer there.</p> : null;
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-0.5 px-1">
      <h2 className="min-w-0 break-words text-[17px] font-extrabold leading-[1.35] tracking-[-0.01em]">
        <Link href={link(`/goals/${encodeURIComponent(goalId)}`)} className="underline-offset-4 hover:underline">{title}</Link>
      </h2>
      <p className="text-[13.5px] tabular-nums text-muted-fg">{leftLine(planned)}</p>
    </div>
  );
}
