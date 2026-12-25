"use client";

/**
 * Which component draws which piece. The shell is the one place that may know
 * every feature with a piece, so no page imports another's; Home only asks
 * lib/arrangement.js for the renderer set here. They load when first needed.
 */

import { useLayoutEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { PieceCard, PieceNote, Loader } from "@/components/ui";
import { CardPiece } from "@/features/agent";
import { piecesElsewhere, setPieceRenderer } from "@/lib/arrangement";
import { cn } from "@/lib/cn";
import { flyParts } from "@/lib/fly-out";

const loading = (source) =>
  function PieceLoading() {
    return (
      <PieceCard source={source}>
        <PieceNote>
          <Loader />
        </PieceNote>
      </PieceCard>
    );
  };

const PlanActionPiece = dynamic(() => import("@/features/completion-plan").then((m) => m.PlanActionPiece), { loading: loading("From your plan") });
const WeeklyTrendPiece = dynamic(() => import("@/features/snapshots").then((m) => m.WeeklyTrendPiece), { loading: loading("From your snapshots") });
const GoalFocusById = dynamic(() => import("@/features/goals-flow").then((m) => m.GoalFocusById), { loading: loading("Your goal") });

export function AgentPiece({ piece, onGoal }) {
  switch (piece.kind) {
    case "plan_action":
      return <PlanActionPiece actionId={piece.actionId} onGoal={onGoal} />;
    case "weekly_trend":
      return <WeeklyTrendPiece goalId={piece.goalId} markWeek={piece.markWeek} />;
    case "card":
      return <CardPiece piece={piece} />;
    default:
      return null;
  }
}

setPieceRenderer(AgentPiece);

/** Comes out of the logo, like every part of a page. */
function Flown({ children, className }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    flyParts(ref.current, 1);
  }, []);
  return (
    <div ref={ref} className={className}>
      <div data-fly="" className="rounded-[var(--radius-xl)]">
        {children}
      </div>
    </div>
  );
}

/** Goals in focus, then the pieces, for a page that can't give them a place of its own. */
export function PieceList({ arrangement }) {
  const { focus } = arrangement;
  const pieces = useMemo(() => piecesElsewhere(arrangement), [arrangement]);
  return (
    // Side by side as on Home where there is room: goals left, pieces right.
    <div className={cn("flex flex-col gap-5", focus.length && pieces.length && "min-[1100px]:grid min-[1100px]:grid-cols-[35fr_65fr] min-[1100px]:items-start")}>
      {focus.length ? (
        <div className={cn("grid gap-5", focus.length > 1 && (pieces.length ? "md:max-[1099px]:grid-cols-2" : "md:grid-cols-2"))}>
          {focus.map((id) => (
            <Flown key={id}>
              <GoalFocusById goalId={id} />
            </Flown>
          ))}
        </div>
      ) : null}
      {/* Its own container: a goal coming or going must not move a card's frame. */}
      <div className="flex flex-col gap-5 empty:hidden">
        {pieces.map((p) => (
          <Flown key={p.key}>
            <AgentPiece piece={p} />
          </Flown>
        ))}
      </div>
    </div>
  );
}
