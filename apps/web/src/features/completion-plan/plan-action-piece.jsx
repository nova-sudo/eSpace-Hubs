"use client";

/**
 * One action of the plan, brought onto the page by the agent: the days around
 * it and, when the agent suggests another date, the action already standing on
 * it. Nothing here saves; Undo and Keep are in the agent's dock.
 */

import { useEffect } from "react";
import Link from "next/link";
import { Badge, Button, Loader, PieceCard, PieceNote, useArrangement } from "@/components/ui";
import { useGoals } from "@/features/goals";
import { useHubLink } from "@/features/hubs";
import { carrySuggestion, setMovedFrom } from "@/lib/arrangement";
import { cn } from "@/lib/cn";
import { findAction, movedLine, pieceDates } from "./move-action";
import { dayOf } from "./plan-editor";
import { dayLabel, relativeDay } from "./plan-timeline";
import { useCompletionPlan } from "./use-completion-plan";

const SOURCE = "From your plan";

/** The goal's own due date, as a day. */
function useGoalDue(goalId) {
  const { allGoals } = useGoals();
  const goal = (allGoals?.l1s ?? []).flatMap((l1) => l1.l2s ?? []).find((g) => g.id === goalId);
  return goal?.dueDate ? String(goal.dueDate).slice(0, 10) : null;
}

export function PlanActionPiece({ actionId, onGoal }) {
  const link = useHubLink();
  const { data, error, refreshing, reload } = useCompletionPlan();
  const { suggestion } = useArrangement();
  const found = findAction(data?.goals, actionId);
  const goalId = found?.goal.goalId ?? null;
  const goalDue = useGoalDue(goalId);
  const move = suggestion?.actionId === actionId && found && !found.action.done ? suggestion : null;
  const due = found ? (found.action.due ?? null) : undefined;

  useEffect(() => {
    if (goalId) onGoal?.(goalId);
  }, [goalId, onGoal]);
  // What the person sees it move from is what Keep checks against.
  useEffect(() => {
    if (move && move.from === undefined && due !== undefined) setMovedFrom(due);
  }, [move, due]);

  if (!data) {
    return (
      <PieceCard source={SOURCE}>
        {error ? (
          <PieceNote action={<Button variant="soft" size="sm" disabled={refreshing} onClick={reload}>Try again</Button>}>
            <span role="alert">Couldn&apos;t load your plan.</span>
          </PieceNote>
        ) : (
          <PieceNote><Loader label="Loading your plan" /></PieceNote>
        )}
      </PieceCard>
    );
  }
  if (!found) {
    return (
      <PieceCard source={SOURCE}>
        <PieceNote>This action isn&apos;t in your plan any more.</PieceNote>
      </PieceCard>
    );
  }

  const today = dayOf();
  const days = pieceDates(data.goals, { actionId, to: move?.to });
  return (
    <PieceCard
      source={SOURCE}
      tone="lav"
      title={found.action.title}
      notes={
        <>
          {move ? <Badge tone="sky">{movedLine(move.from === undefined ? due : move.from, today)}</Badge> : null}
          {move && goalDue && move.to > goalDue ? <Badge tone="lemon">After the goal&apos;s due date</Badge> : null}
          {found.action.done ? <Badge tone="mint">Done</Badge> : null}
        </>
      }
      action={
        <Button as={Link} href={link("/plan")} variant="soft" size="sm" onClick={(e) => {
            // A new tab leaves this page, and its suggestion, where they are.
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey) carrySuggestion();
          }}>
          Open in Plan
        </Button>
      }
    >
      <p className="-mt-3 break-words text-[13px] text-muted-fg">
        {found.goal.title}
        {found.action.due && !move ? ` · By ${dayLabel(found.action.due, today)}` : ""}
      </p>
      {days.length > 0 ? (
        <ol aria-label="Days in your plan" className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
          {days.map((d) => (
            <Day key={d.day} day={d} today={today} />
          ))}
        </ol>
      ) : (
        <PieceNote>This action has no date yet.</PieceNote>
      )}
    </PieceCard>
  );
}

function Day({ day, today }) {
  const target = day.actions.some((a) => a.moving);
  return (
    <li className={cn("flex min-w-0 flex-col gap-2 rounded-[16px] p-3", target ? "bg-sky text-sky-ink" : "bg-card-alt")}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[14px] font-extrabold">{dayLabel(day.day, today)}</span>
        <span className={cn("text-[12px]", !target && "text-muted-fg")}>{relativeDay(day.day, today)}</span>
      </div>
      {day.actions.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {day.actions.map((a) => (
            <li key={a.id} className={cn("break-words rounded-[12px] bg-card px-2.5 py-2 text-[13px] leading-[1.35] text-fg", a.moving && "font-bold ring-2 ring-[var(--spark-sky)]")}>
              {a.title}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12.5px] text-muted-fg">Nothing else due</p>
      )}
    </li>
  );
}
