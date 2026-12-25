"use client";

/**
 * The conversation on Home as sticky notes: down the left side first, then
 * down the right (notes-layout.js), or a strip on top where there is no room
 * beside the page. Home gives them its stage and lays itself out in the room
 * they leave (`onRoom`); the shell hands this component over, because
 * goals-flow doesn't know the agent.
 *
 * The notes keep their order and their place in the tree in every form.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { getArrangement, isShowing, revealPage } from "@/lib/arrangement";
import { cn } from "@/lib/cn";
import { flyParts } from "@/lib/fly-out";
import { closeTurnNote, pickTurn, useConversation } from "./agent-store";
import { bringsPage, canPick, openNotes, pressNote, shownExchange, spokenText } from "./conversation";
import { Note, tintOf } from "./note";
import { NOTE_W, notesLayout } from "./notes-layout";
import { showExchange, shownExchangeId, useShownExchangeId } from "./presence-flags";
import { useAgent } from "./use-agent";

const MOVES = "transition-[left,top] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none";
const count = (n) => `${n} ${n === 1 ? "note" : "notes"}`;

/** The answer that was still coming when the person left Home. */
let leftRunning = null;

/** An answer that ends while the notes are on screen, read out once. */
function useAnnounced(latest) {
  const [line, setLine] = useState("");
  const was = useRef(null);
  useEffect(() => {
    const now = latest ? `${latest.id} ${latest.status}` : null;
    if (was.current === `${latest?.id} running`) {
      if (latest.status === "done") setLine(spokenText(latest));
      if (latest.status === "waiting") setLine(`${spokenText(latest)} Needs your answer.`);
    }
    if (latest?.status === "running") setLine("");
    was.current = now;
  }, [latest]);
  return line;
}

export function AgentNotes({ stage, min, onRoom }) {
  const conversation = useConversation();
  const { turns, latest, say, answer, again } = useAgent();
  const notes = useMemo(() => openNotes(conversation), [conversation]);
  const shown = shownExchange(notes, useShownExchangeId());
  const locked = !canPick(turns);
  const [heights, setHeights] = useState({});
  const [listingWanted, setListing] = useState(false);
  const [stripH, setStripH] = useState(0);
  const root = useRef(null);
  const spoken = useAnnounced(latest);

  const layout = useMemo(
    () => notesLayout({ ids: notes.map((t) => t.id), heights, picked: shown?.id ?? null, width: stage.width, height: stage.height, min }),
    [notes, heights, shown?.id, stage.width, stage.height, min],
  );
  const strip = layout.mode === "strip";
  const listing = strip && listingWanted;

  // The open list lies over the page; only the closed strip takes room from it.
  useLayoutEffect(() => {
    const el = root.current;
    if (!strip || listing || !el) return undefined;
    const look = () => setStripH(el.offsetHeight);
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    return () => ro.disconnect();
  }, [strip, listing]);

  const { left, right } = layout.room;
  const top = strip ? stripH : 0;
  useLayoutEffect(() => onRoom({ left, right, top }), [onRoom, left, right, top]);
  useLayoutEffect(() => () => onRoom({ left: 0, right: 0, top: 0 }), [onRoom]);

  // Leaving Home put away what the answer had on the page. One that is still
  // coming, needs the person, or failed meanwhile is what they come back to.
  const now = useRef(latest);
  now.current = latest;
  useEffect(() => {
    const turn = now.current;
    if (turn && !shownExchangeId() && turn.status === "error" && turn.id === leftRunning) showExchange(turn.id);
    if (turn && shownExchangeId() === turn.id && bringsPage(turn) && !isShowing(getArrangement())) pickTurn(turn);
    return () => {
      leftRunning = now.current?.status === "running" ? now.current.id : null;
    };
  }, []);

  // The strip lies over the top of the page, so what is scrolled to stops under it.
  useEffect(() => {
    if (!top) return undefined;
    const { style } = document.documentElement;
    style.scrollPaddingTop = `calc(var(--header-height) + ${top}px)`;
    return () => style.removeProperty("scroll-padding-top");
  }, [top]);
  useEffect(() => setListing(false), [latest?.id]);

  const onHeight = useCallback((id, h) => setHeights((all) => (all[id] === h ? all : { ...all, [id]: h })), []);

  const pick = (turn) => {
    const does = pressNote(turn, { shownId: shown?.id, locked, showing: isShowing(getArrangement()) });
    if (does === "unpick") showExchange(null);
    if (does !== "pick") return;
    pickTurn(turn);
    setListing(false);
  };
  /** The button it was pressed with goes, so the focus goes to the note it is in. */
  const settle = (turn, act) => {
    root.current?.querySelector(`[data-note-pick="${turn.id}"]`)?.focus({ preventScroll: true });
    act();
  };
  /** A pressed choice goes with the note it was on, so the focus goes to the new one. */
  const choose = (...said) => {
    if (say(...said)) requestAnimationFrame(() => root.current?.querySelector("[data-note-pick][aria-pressed=true]")?.focus({ preventScroll: true }));
  };
  const close = (turn, i) => {
    // What it put on the page goes with it. An earlier answer's card or move stays.
    if (turn.id === shown?.id && bringsPage(turn)) revealPage();
    closeTurnNote(turn.id);
    requestAnimationFrame(() => {
      const left = [...(root.current?.querySelectorAll("[data-note-pick]") ?? [])].filter((el) => el.offsetParent);
      (left[Math.min(i, left.length - 1)] ?? document.querySelector("[data-agent-logo]"))?.focus({ preventScroll: true });
    });
  };

  return (
    <>
      <p aria-live="polite" className="sr-only">
        {spoken}
      </p>
      {notes.length ? (
        <div
          ref={root}
          data-agent-notes=""
          className={strip ? "fixed inset-x-0 top-[var(--header-height)] z-[4] isolate bg-bg px-4 pb-3 pt-1 sm:px-6" : "pointer-events-none absolute inset-0 z-[4] isolate"}
        >
          <ol aria-label="Your questions" className={cn(strip && "flex flex-col gap-2.5", listing && "-m-1.5 max-h-[60dvh] p-1.5 overflow-y-auto overscroll-contain")}>
            {notes.map((t, i) => {
              const picked = t.id === shown?.id;
              return (
                <Placed key={t.id} id={t.id} rect={layout.rects[t.id]} hidden={strip && !listing && !picked} onHeight={onHeight}>
                  <Note
                    turn={t}
                    tint={tintOf(turns.indexOf(t))}
                    picked={picked}
                    latest={t === latest}
                    locked={locked}
                    maxHeight={t.status === "waiting" ? (strip ? "60dvh" : stage.height - 48) : strip ? "30dvh" : "40vh"}
                    onPick={() => pick(t)}
                    onClose={() => close(t, i)}
                    onSay={choose}
                    onAnswer={(approved) => settle(t, () => answer(approved))}
                    onRetry={() => settle(t, again)}
                  />
                </Placed>
              );
            })}
          </ol>
          {/* One note that is already in full has no list to open. */}
          {strip && !(shown && notes.length === 1) ? (
            <Button variant="soft" size="sm" aria-expanded={listing} className={cn("max-sm:h-[44px]", (shown || listing) && "mt-2.5")} onClick={() => setListing((v) => !v)}>
              {listing ? "Hide notes" : count(notes.length)}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** A note's place. It flies out of the logo when it is new, slides when it moves, and comes to the front when pointed at. */
function Placed({ id, rect, hidden, onHeight, children }) {
  const li = useRef(null);
  useLayoutEffect(() => {
    const el = li.current;
    const look = () => el.offsetHeight && onHeight(id, el.offsetHeight);
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    flyParts(el, 1);
    return () => ro.disconnect();
  }, [id, onHeight]);
  return (
    <li
      ref={li}
      className={cn(rect && `pointer-events-auto absolute z-[var(--z)] hover:z-[99] focus-within:z-[99] ${MOVES}`, hidden && "hidden")}
      style={rect ? { left: rect.x, top: rect.y, width: NOTE_W, "--z": rect.z } : undefined}
    >
      <div data-fly="" className="rounded-[var(--radius-lg)]">
        {children}
      </div>
    </li>
  );
}
