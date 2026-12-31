"use client";

/**
 * Which component draws which piece. The shell is the one place that may know
 * every feature with a piece, so no page imports another's; Home only asks
 * lib/arrangement.js for the renderer set here. They load when first needed.
 */

import { useLayoutEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { Flown, Loader, PieceCard, PieceNote } from "@/components/ui";
import { AgentNotes, CardPiece, HomePins } from "@/features/agent";
import { firstOfAnswer, piecesElsewhere, setNotesRenderer, setPieceRenderer, setPinsRenderer } from "@/lib/arrangement";
import { cn } from "@/lib/cn";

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

// The file itself, not the hub's barrel, which brings every manager page along.
const DeliveredWork = dynamic(() => import("@/hubs/manager/deliverables/delivered-work").then((m) => m.DeliveredWork), { loading: loading("Their work") });

export function AgentPiece({ piece, onGoal }) {
  switch (piece.kind) {
    case "plan_action":
      return <PlanActionPiece actionId={piece.actionId} onGoal={onGoal} />;
    case "weekly_trend":
      return <WeeklyTrendPiece goalId={piece.goalId} markWeek={piece.markWeek} onGoal={onGoal} />;
    case "deliverables":
      return <DeliveredWork userId={piece.userId} goalId={piece.goalId} goalTitle={piece.goalTitle} />;
    case "card":
      return <CardPiece piece={piece} />;
    default:
      return null;
  }
}

setPieceRenderer(AgentPiece);
setNotesRenderer(AgentNotes);
setPinsRenderer(HomePins);

/** Goals in focus, then the pieces, for a page that can't give them a place of its own. */
export function PieceList({ arrangement }) {
  const { focus } = arrangement;
  const pieces = useMemo(() => piecesElsewhere(arrangement), [arrangement]);
  return (
    // Side by side as on Home where there is room: goals left, pieces right.
    <div className="@container">
      <div className={cn("flex flex-col gap-5", focus.length && pieces.length && "@min-[860px]:grid @min-[860px]:grid-cols-[35fr_65fr] @min-[860px]:items-start")}>
        {focus.length ? (
          <div className={cn("grid gap-5", focus.length > 1 && (pieces.length ? "@min-[640px]:@max-[859px]:grid-cols-2" : "@min-[640px]:grid-cols-2"))}>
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
            <div key={p.key} data-piece={p.key}>
              <Flown>
                <AgentPiece piece={p} />
              </Flown>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const px = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
const goTo = (top) => {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: still ? "auto" : "smooth" });
};

/**
 * The pieces on top of a page's own content. Stays mounted while the page
 * does: a new piece that would start out of sight is scrolled to, and once
 * they are put back the page returns to where it was read.
 */
export function TopPieces({ arrangement, showing }) {
  const root = useRef(null);
  const read = useRef(null);
  const before = useRef("");
  const tall = useRef(0);
  const { focus, actions, pieces } = arrangement;
  const last = showing ? (firstOfAnswer(arrangement) ?? "") : "";
  const what = showing ? JSON.stringify([focus, actions, pieces.map((p) => p.key)]) : "";
  useLayoutEffect(() => {
    const was = before.current;
    before.current = what;
    if (what === was) return;
    if (!what) {
      // Someone who already scrolled on to the page itself stays there.
      if (read.current !== null && window.scrollY < tall.current) goTo(read.current);
      read.current = null;
      return;
    }
    const el = (was && last && root.current.querySelector(`[data-piece="${CSS.escape(last)}"]`)) || root.current;
    tall.current = root.current.offsetHeight;
    const head = px("--header-height") + px("--notes-top");
    const free = window.innerHeight - head - px("--dock-space");
    const { top, height } = el.getBoundingClientRect();
    if (top >= head && top + Math.min(height, free) <= head + free) return;
    read.current ??= window.scrollY;
    goTo(window.scrollY + top - head - 16);
  }, [what, last]);
  return <div ref={root} className={showing ? "pb-6" : undefined}>{showing ? <PieceList arrangement={arrangement} /> : null}</div>;
}
