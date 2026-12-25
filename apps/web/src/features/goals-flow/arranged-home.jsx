"use client";

/**
 * Home while the agent has something to show: the goals it is about grow
 * and its pieces fly out of the logo and join their goal by a line. The rest
 * of the map waits behind Put it back. Where things stand is arrange-layout.js.
 *
 * Everything is placed by position in one container, in every width, because
 * a card's frame reloads (and loses what was typed) when its node moves.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getPieceRenderer, piecesElsewhere } from "@/lib/arrangement";
import { flyParts } from "@/lib/fly-out";
import { arrangedGoals, layoutArrangement } from "./arrange-layout";
import { GoalFocusCard, GoneGoal } from "./focus-card";
import { elbow } from "./map-layout";
import { goalPath } from "./use-goal-rows";
import { useTravel } from "./use-travel";

/** Room for the dock; `--dock-space` (set by the shell) adds what a tall one needs. */
const DOCK_ROOM = 200;
const MOVES = "transition-[left,top,width] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none";

const at = (r) => ({ left: r.x, top: r.y, width: r.w, height: r.h });

export function ArrangedHome({ treeRows, arrangement, stage, room, link, memory }) {
  const [heights, setHeights] = useState({});
  const [owners, setOwners] = useState({});
  const focus = useMemo(() => arrangedGoals(treeRows, arrangement.focus), [treeRows, arrangement.focus]);
  const pieces = useMemo(() => piecesElsewhere(arrangement), [arrangement]);

  const layout = useMemo(
    () =>
      layoutArrangement({
        width: stage.width,
        height: stage.height,
        focus: focus.map((f) => f.id),
        pieces: pieces.map((p) => ({ key: p.key, goalId: p.goalId ?? owners[p.key] ?? null })),
        heights,
        padBottom: DOCK_ROOM,
        room,
      }),
    [stage, room, focus, pieces, owners, heights],
  );
  const root = useTravel(memory, arrangement.focus.join("\n"));

  const onHeight = useCallback((key, h) => setHeights((all) => (all[key] === h ? all : { ...all, [key]: h })), []);
  const onGoal = useCallback((key, goalId) => setOwners((all) => (all[key] === goalId ? all : { ...all, [key]: goalId })), []);

  // A piece that joins the ones already here may stand under the dock or below the window.
  const newest = pieces.at(-1)?.key;
  const seen = useRef(newest);
  const { y: top, h: tall } = layout.rects[newest] ?? {};
  useEffect(() => {
    if (seen.current === newest) return;
    seen.current = newest;
    const el = root.current;
    if (top === undefined || !el) return;
    const free = stage.height - DOCK_ROOM;
    if (top >= el.scrollTop && top + Math.min(tall, free) <= el.scrollTop + free) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: top - 28, behavior: still ? "auto" : "smooth" });
  }, [root, newest, top, tall, stage.height]);

  return (
    <div ref={root} className="absolute inset-0 overflow-y-auto overflow-x-hidden [scrollbar-width:thin]">
      <div className="pb-[max(0px,calc(var(--dock-space,200px)-200px))]">
        <div className="relative" style={{ height: layout.height }}>
          <svg aria-hidden="true" width="100%" height={layout.height} className="pointer-events-none absolute inset-0 animate-[ui-fade_500ms_ease-out_500ms_both] motion-reduce:animate-none">
            {layout.links.map((l) => (
              <g key={l.to} stroke="var(--fg)" strokeWidth="1.75">
                <path d={elbow(l.x1, l.y1, l.x2, l.y2)} fill="none" strokeLinecap="round" />
                <circle cx={l.x2} cy={l.y2} r="3.5" fill="var(--bg)" />
              </g>
            ))}
          </svg>
          {focus.map(({ id, item }) => {
            const place = { style: at(layout.rects[`g:${id}`]), className: `absolute ${MOVES}` };
            return item ? <GoalFocusCard key={id} item={item} compact={layout.mode === "list"} href={link(goalPath(id))} {...place} /> : <GoneGoal key={id} {...place} />;
          })}
          {pieces.map((p) => (
            <PlacedPiece key={p.key} piece={p} rect={layout.rects[p.key]} onHeight={onHeight} onGoal={onGoal} />
          ))}
        </div>
      </div>
    </div>
  );
}

function PlacedPiece({ piece, rect, onHeight, onGoal }) {
  const Piece = getPieceRenderer();
  const box = useRef(null);
  const { key } = piece;
  useLayoutEffect(() => {
    const el = box.current;
    // Measured inside the flying part, whose own size the flight doesn't change.
    const ro = new ResizeObserver(() => onHeight(key, el.offsetHeight));
    ro.observe(el);
    onHeight(key, el.offsetHeight);
    flyParts(el.parentElement, 1);
    return () => ro.disconnect();
  }, [key, onHeight]);
  const goal = useCallback((id) => onGoal(key, id), [key, onGoal]);
  return (
    <div className={`absolute ${MOVES}`} style={{ left: rect.x, top: rect.y, width: rect.w }}>
      <div ref={box} data-fly="" className="rounded-[var(--radius-xl)]">
        {Piece ? <Piece piece={piece} onGoal={goal} /> : null}
      </div>
    </div>
  );
}
