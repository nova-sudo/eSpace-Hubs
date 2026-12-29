"use client";

/**
 * The agent, present on every page of a hub that has one: its logo, and the
 * bar at the bottom with its box between the page icons. Mounted once per hub,
 * in app/[hub]/layout.jsx and not in <AppShell>, because each page brings its
 * own AppShell: up here the bar stands still while pages change, the logo can
 * travel between the map and the box, a spoken answer is heard to its end, and
 * a half-typed message is still there on the next page.
 *
 * On Home the logo stands in the middle of the map; elsewhere, and while the
 * person asks, it is in the box. What the agent shows goes on the page
 * (lib/arrangement.js): Home and Plan rearrange themselves, other pages get it
 * on top of their content. While something is showing the box stays open with
 * the way back above it. Once the person uses the page it closes to its small
 * size (useMakeWay), so it isn't in their way. The questions and replies are
 * notes on the page (features/agent AgentNotes): Home draws them itself, the
 * others in the place PageContainer gives, where they are put away on every
 * new page. Where the page itself is the conversation (features/agent
 * AgentHome) the box is its input, and nothing is said twice.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { LivingLogo, useAnswerPlace, useArrangement, useCanRearrange, useDrawsNotes, useKeepBlocked, useNotesAway, useReportedLogoRaised, useReportedPageStatus } from "@/components/ui";
import {
  AgentDock,
  exchangeAfterLeaving,
  noteFromPage,
  openNotes,
  showExchange,
  useAgentListening,
  useOpening,
  useConversation,
  useConversationOnPage,
  useSpokenAnswers,
} from "@/features/agent";
import { hasAgentHome, hasGoalsMap, useActiveHub } from "@/features/hubs";
import { arriveOnPage, clearArrangement, getArrangement, getKeepBlocked, hasPieces, isShowing, revealPage, setNotesAway, setSuggestion, subscribeDrop, subscribeReveal } from "@/lib/arrangement";
import { isAgentData, onAgentChange } from "@/lib/agent-changes";
import { shortDate } from "@/lib/date";
import { PageNotes } from "./agent-page-notes";
import { PieceList, TopPieces } from "./agent-pieces";
import { boxSize, dockHas, dockMoment, escapeStep, foldsByItself, isTucked, keepState, logoPlace, logoPress, logoState, piecesPlace, scrolledByHand, stillTucked, writing } from "./agent-place";
import { AgentBar } from "./agent-bar";
import { useArrival, useGoing, useLeavePage } from "./leave-page";
import { useLogoPath } from "./logo-path";
import { subscribeMessageBox } from "./message-box";

const DOCK_ID = "agent-dock";

/** Focus the message field, except on touch, where it would throw the keyboard up. */
function focusInput(root, fallback) {
  const fine = window.matchMedia("(pointer: fine)").matches;
  const input = root?.querySelector("[data-agent-input]");
  // A tucked dock has its input put away.
  const target = (fine || !fallback) && input?.offsetParent ? input : fallback;
  target?.focus({ preventScroll: Boolean(fallback) });
}

const drafting = (dock) => Boolean(dock?.querySelector("[data-agent-input]")?.value.trim());

export function AgentPresence() {
  const hub = useActiveHub();
  return hasAgentHome(hub?.id) ? <Presence key={hub.id} hubId={hub.id} home={`/${hub.id}`} hasMap={hasGoalsMap(hub.id)} /> : null;
}

/** What SWR holds is loaded again after the agent changes something; the stores do it themselves. */
function useFreshAfterAgent() {
  const { mutate } = useSWRConfig();
  useEffect(() => onAgentChange(() => mutate(isAgentData)), [mutate]);
}

function useScrolledAway(watch) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!watch) return undefined;
    const look = () => setAway(window.scrollY > 60);
    look();
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, [watch]);
  return watch && away;
}

/** Under this the dock would lie over what it talks about. */
function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 960px)");
    const look = () => setWide(query.matches);
    look();
    query.addEventListener("change", look);
    return () => query.removeEventListener("change", look);
  }, []);
  return wide;
}

const droppedLine = (day) => `The move to ${shortDate(`${day}T00:00:00`)} wasn't saved.`;

function sayDropped(move, how) {
  if (!move) return;
  toast(droppedLine(move.to));
  noteFromPage(`${how} without keeping the move of action ${move.actionId} to ${move.to}. It was not saved.`);
}

/** What the page now shows, for someone who can't see it move. */
function showingLine({ focus, actions, pieces }) {
  const count = (n, one) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : null);
  const what = [count(focus.length, "goal"), count(actions.length, "action"), count(pieces.length, "piece")].filter(Boolean);
  return what.length ? `Now on the page: ${what.join(", ")}.` : "";
}

/** How much of the window the box and what stands above it cover (`--dock-space`), while it is open. */
function useDockSpace(dock, { open, tucked }) {
  // Before paint, so the watcher of the open box is gone when it closes.
  useLayoutEffect(() => {
    const el = dock.current;
    // A tucked box keeps its room: the page must not shift under the press that tucked it.
    if (!open || tucked || !el) return undefined;
    const [tray, bar] = [el.querySelector(".agent-tray"), el.closest(".agent-bar")];
    const look = () => document.documentElement.style.setProperty("--dock-space", `${bar.offsetHeight + tray.offsetHeight + 48}px`);
    look();
    const ro = new ResizeObserver(look);
    ro.observe(tray);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [dock, open, tucked]);
  useEffect(() => {
    if (!open) return undefined;
    return () => document.documentElement.style.removeProperty("--dock-space");
  }, [open]);
}

/** The size the bar came from, for the timing of its next move (globals.css `data-from`). */
function useFrom(size) {
  const [trip, setTrip] = useState({ from: size, to: size });
  if (trip.to === size) return trip.from;
  setTrip({ from: trip.to, to: size });
  return trip.to;
}

/** The page scrolls by itself to a new answer; this long after one, a scroll says nothing about the person. */
const SETTLES_MS = 1200;

/**
 * Calls `onUse` when the person uses the page rather than the dock or a note: a press,
 * scrolling it, or the keyboard's focus. What happens inside a card's frame
 * isn't seen out here, only that the frame took the focus or the page scrolled.
 */
function useMakeWay(on, dock, stage, arrangement, onUse) {
  const changed = useRef(0);
  const scrollers = useRef(new WeakMap());
  useEffect(() => {
    changed.current = Date.now();
  }, [arrangement.focus, arrangement.actions, arrangement.pieces]);
  useEffect(() => {
    if (!on) return undefined;
    const busyWriting = () => {
      const input = dock.current?.querySelector("[data-agent-input]");
      return Boolean(input) && writing({ focused: document.activeElement === input, draft: input.value, touch: !window.matchMedia("(pointer: fine)").matches });
    };
    const outside = (el) => !stage.current?.contains(el) && !el.closest?.("[data-agent-notes]");
    const look = (e) => {
      if (outside(e.target) && !(e.type === "wheel" && busyWriting())) onUse();
    };
    const onBlur = () => {
      if (document.activeElement?.tagName === "IFRAME" && outside(document.activeElement)) onUse();
    };
    const onScroll = (e) => {
      const el = e.target === document ? document.scrollingElement : e.target;
      const now = { top: el.scrollTop, height: el.scrollHeight };
      const byHand = scrolledByHand(scrollers.current.get(el), now);
      scrollers.current.set(el, now);
      if (byHand && Date.now() - changed.current > SETTLES_MS && outside(el) && !busyWriting()) onUse();
    };
    const seen = { capture: true, passive: true };
    const kinds = ["pointerdown", "wheel", "focusin"];
    kinds.forEach((k) => document.addEventListener(k, look, seen));
    document.addEventListener("scroll", onScroll, seen);
    window.addEventListener("blur", onBlur);
    return () => {
      kinds.forEach((k) => document.removeEventListener(k, look, seen));
      document.removeEventListener("scroll", onScroll, seen);
      window.removeEventListener("blur", onBlur);
    };
  }, [on, dock, stage, onUse]);
}

function Presence({ hubId, home, hasMap }) {
  useFreshAfterAgent();
  const pathname = usePathname();
  const going = useGoing();
  const page = useReportedPageStatus();
  const raised = useReportedLogoRaised();
  const listening = useAgentListening();
  const onPage = useConversationOnPage();
  const conversation = useConversation();
  const { turns } = conversation;
  const latest = turns.at(-1);
  const last = useRef(latest);
  last.current = latest;
  const said = useRef(conversation);
  said.current = conversation;
  const arrangement = useArrangement();
  const canRearrange = useCanRearrange();
  const [wanted, setOpen] = useState(false);
  // What came of a suggestion, until the next question.
  const [line, setLine] = useState(null);
  const [saved, setSaved] = useState(null);
  const stage = useRef(null);
  const logo = useRef(null);
  const dock = useRef(null);
  const wide = useWide();
  const showing = isShowing(arrangement) && !onPage;
  const drawsNotes = useDrawsNotes();
  const answerPlace = useAnswerPlace();
  // Every new page opens as itself, with the notes put away.
  const away = useNotesAway();
  const notes = drawsNotes && !away && openNotes(conversation).length > 0;
  const stays = dockHas({ showing, notes });
  // The page is a conversation that has begun: the box is its input.
  const talks = onPage && turns.length > 0;
  const open = onPage ? talks : wanted || stays;
  const where = piecesPlace({ pieces: hasPieces(arrangement), onPage, canRearrange, hasPlace: answerPlace !== null });
  const { suggestion, notice } = arrangement;
  const [tuckedAt, setTuckedAt] = useState(null);
  const now = dockMoment(latest, notes);
  const tucked = isTucked({ showing: stays && !onPage, listening, tuckedAt, now });
  const kept = keepState(suggestion, useKeepBlocked());

  useSpokenAnswers();
  useOpening(hubId, hasMap && canRearrange && pathname === home && turns.length === 0 && !showing && !wanted);
  useArrival();
  useDockSpace(dock, { open, tucked });
  useMakeWay(stays && !tucked && !onPage, dock, stage, arrangement, useCallback(() => setTuckedAt(now), [now]));
  useEffect(() => setTuckedAt((at) => (stays ? stillTucked(at, now) : null)), [stays, now]);
  // Coming back to notes that are already there, nobody asked for the dock.
  const moment = useRef(null);
  const asked = useRef(false);
  moment.current = latest?.status === "running" ? null : now;
  useLayoutEffect(() => {
    if (notes && !asked.current && !dock.current?.contains(document.activeElement)) setTuckedAt(moment.current);
    asked.current = false;
  }, [notes]);
  // The last note went: cleared, the dock is ready for a new start; closed, it goes too.
  const had = useRef(false);
  useEffect(() => {
    if (had.current && !notes && drawsNotes) {
      const cleared = turns.length === 0;
      setOpen(cleared);
      if (cleared) focusInput(dock.current, dock.current);
    }
    had.current = notes;
  }, [notes, drawsNotes, turns.length]);
  // A question, or an answer that needs the person, brings them out.
  useLayoutEffect(() => {
    if (exchangeAfterLeaving(last.current)) setNotesAway(false);
    // Once each: put away while the answer is still coming, they stay away.
  }, [latest?.id, latest?.status]);
  // What an answer puts on the page comes with its words.
  const brought = hasPieces(arrangement) ? arrangement.turnId : null;
  useLayoutEffect(() => {
    if (brought) setNotesAway(false);
  }, [brought]);
  // The page's end stays clear of the dock (globals.css).
  const busy = notes || where === "top";
  useLayoutEffect(() => {
    if (!answerPlace) return undefined;
    answerPlace.dataset.busy = String(busy);
    return () => delete answerPlace.dataset.busy;
  }, [answerPlace, busy]);
  /** Close the box to its small size, unless a message is half typed. */
  const fold = useCallback(() => {
    if (drafting(dock.current)) return;
    if (dock.current?.contains(document.activeElement)) logo.current?.focus({ preventScroll: true });
    setTuckedAt(now);
  }, [now]);
  const ran = useRef(null);
  useEffect(() => {
    const was = ran.current;
    ran.current = latest?.status;
    if (notes && foldsByItself({ was, status: latest?.status, small: !wide, drafting: drafting(dock.current) })) fold();
  }, [latest?.status, notes, wide, fold]);
  // On a small window the dock would lie over the note's yes and no.
  const asks = notes && latest?.status === "waiting";
  useEffect(() => {
    if (asks && !(wide && window.innerHeight >= 760)) fold();
  }, [asks, wide, fold]);
  // On a phone what stands above the box would lie over the action whose date it suggests; the box has Undo and Keep.
  const suggests = notes && Boolean(suggestion);
  useEffect(() => {
    if (suggests && window.innerWidth < 640) fold();
  }, [suggests, fold]);
  useEffect(() => {
    if (!saved) return undefined;
    const timer = setTimeout(() => setSaved(null), 3000);
    return () => clearTimeout(timer);
  }, [saved]);
  useEffect(() => setLine(null), [latest?.id]);

  // Before the new page is painted, so it never shows the last one's pieces.
  useLayoutEffect(() => {
    sayDropped(arriveOnPage(pathname), "The user left the page");
    showExchange(exchangeAfterLeaving(last.current));
    setLine(null);
    setOpen(false);
    setNotesAway(!exchangeAfterLeaving(last.current));
  }, [pathname]);

  // The person asked for what is underneath, so nothing stays in front of it.
  useEffect(
    () =>
      subscribeReveal((dropped) => {
        sayDropped(dropped, "The user went back to the page");
        showExchange(exchangeAfterLeaving(last.current));
        setLine(null);
        setOpen(false);
      }),
    [],
  );

  // The page dropped the move because of what the person did there.
  useEffect(
    () =>
      subscribeDrop((move) => {
        noteFromPage(`The user ticked action ${move.actionId}, so its move to ${move.to} was dropped. The move was not saved.`);
        if (isShowing(getArrangement())) setLine(droppedLine(move.to));
        else toast(droppedLine(move.to));
      }),
    [],
  );

  const onHome = (going.href ?? pathname) === home;
  // On the way out the box is what the next page will have.
  const leaving = going.href !== null && going.href !== pathname;
  const scrolled = useScrolledAway(onHome);
  const inUse = open && !(leaving && !stays);
  const place = logoPlace({ onHome, scrolled, open: inUse, reading: talks });
  const size = boxSize({ place, open: inUse, tucked, suggestion: Boolean(suggestion) });
  const from = useFrom(size);
  useLogoPath(stage, logo);
  // On the map its place stays marked while the logo is down in the box.
  const seat = onHome && wanted && !stays && !onPage && !scrolled;

  const state = logoState({ page, listening, running: latest?.status === "running", waiting: latest?.status === "waiting" || Boolean(suggestion) });

  const close = useCallback(() => {
    setOpen(false);
    logo.current?.focus({ preventScroll: true });
  }, []);

  /** The whole dock again, ready to type in. */
  const untuck = useCallback(() => {
    flushSync(() => setTuckedAt(null));
    focusInput(dock.current, dock.current);
  }, []);

  /** Nothing was stored, so dropping a suggestion is all there is to undo. */
  const undo = useCallback(() => {
    const move = getArrangement().suggestion;
    if (move?.status === "saving") return;
    if (move) noteFromPage(`The user undid the suggested move of action ${move.actionId} to ${move.to}. Nothing was saved.`);
    setLine(null);
    setSuggestion(null);
    // The buttons it was pressed with are gone.
    if (move) focusInput(dock.current, dock.current);
  }, []);

  /** The page as it was. The box stays, empty, unless it was tucked away. */
  const putBack = useCallback(() => {
    undo();
    clearArrangement();
    // An answer still coming, or a question for the person, stays.
    showExchange(exchangeAfterLeaving(last.current));
    setLine(null);
    setOpen(!tucked);
    logo.current?.focus({ preventScroll: true });
  }, [undo, tucked]);

  const keep = useCallback(async () => {
    const move = getArrangement().suggestion;
    if (!move || move.status === "saving" || !keepState(move, getKeepBlocked()).ready) return;
    setLine(null);
    setSuggestion({ status: "saving" });
    const r = await import("@/features/completion-plan")
      .then((m) => m.keepPlanMove(move))
      .catch(() => ({ status: "failed", line: "It wasn't saved. Try again." }));
    const said = r.status === "kept" ? "Kept. Your plan is saved." : r.line;
    const now = getArrangement();
    const still = now.suggestion?.status === "saving" && now.suggestion.actionId === move.actionId && now.suggestion.to === move.to;
    if (still) setSuggestion(r.status === "failed" ? { status: "failed" } : null);
    if (still && r.status !== "failed" && isShowing(getArrangement())) focusInput(dock.current, dock.current);
    // The dock says it, unless the page has moved on or the dock goes with the suggestion.
    if (isShowing(getArrangement()) && still) (r.status === "kept" ? setSaved : setLine)(said);
    else toast(said);
    if (r.status === "kept") noteFromPage(`The user kept the move of action ${move.actionId} to ${move.to}. It is saved.`);
    if (r.status === "changed") noteFromPage(`The move of action ${move.actionId} to ${move.to} was not saved: ${r.line}`);
  }, []);

  // Opened by the person, and not by an answer arriving while they type elsewhere.
  useEffect(() => {
    if (wanted) focusInput(dock.current, dock.current);
  }, [wanted]);

  useEffect(() => {
    if (!open || onPage) return undefined;
    const onKey = (e) => {
      // The input keeps Escape while it listens or the agent works; other layers keep their own.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const layer = e.target.closest?.("[role=dialog], [role=menu]");
      if (layer && layer !== dock.current) return;
      const step = escapeStep({ open, showing, notes });
      if (step === "restore") putBack();
      else if (step === "tuck") {
        setTuckedAt(now);
        showExchange(exchangeAfterLeaving(last.current));
        logo.current?.focus({ preventScroll: true });
      }
      else close();
    };
    const onDown = (e) => {
      // While it stays, the page is what the person works on.
      if (stays) return;
      if (!stage.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, onPage, showing, notes, stays, now, close, putBack]);

  const toMessageBox = useCallback(() => {
    // Its own input, on the empty page; the box once there is a conversation.
    if (onPage) focusInput(talks ? dock.current : document.querySelector("main"));
    else if (tucked) untuck();
    else if (open) focusInput(dock.current);
    else {
      // The chat comes back with its notes. Another page keeps them behind their tab.
      if (pathname === home) {
        asked.current = openNotes(said.current).length > 0;
        setNotesAway(false);
      }
      setOpen(true);
    }
  }, [onPage, talks, open, tucked, untuck, pathname, home]);
  useEffect(() => subscribeMessageBox(toMessageBox), [toMessageBox]);

  // "/" talks to the agent from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      const taken = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable], [role=dialog]");
      if (e.key !== "/" || taken || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      toMessageBox();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toMessageBox]);

  const leave = useLeavePage();
  /** The map as it is without the agent. What was said comes back with the next press. */
  const toMap = (e) => {
    if (pathname !== home) {
      setOpen(false);
      leave(e, home);
      return;
    }
    setNotesAway(true);
    revealPage();
  };
  const press = logoPress({ open, tucked, stays, onPage, hasMap });
  const label = press === "map" ? "Back to the map" : press === "close" ? "Close the message box" : "Ask the agent";

  const slot = (name) => (onPage ? null : answerPlace?.querySelector(`[data-${name}-slot]`));

  return (
    <div className="no-print">
      <div aria-hidden="true" className="ground" />
      {slot("notes") ? createPortal(<PageNotes away={away} onAway={setNotesAway} />, slot("notes")) : null}
      {slot("pieces") ? createPortal(<TopPieces arrangement={arrangement} showing={where === "top"} />, slot("pieces")) : null}
      <p aria-live="polite" className="sr-only">
        {where ? showingLine(arrangement) : ""}
      </p>
      <div ref={stage} className="agent-stage" data-size={size} data-from={from} data-raised={raised} data-seat={seat}>
        <span aria-hidden="true" className="agent-seat" />
        <AgentBar>
          <section ref={dock} id={DOCK_ID} aria-label="Ask the agent" tabIndex={-1} data-open={open} data-tucked={tucked} className="agent-dock">
            <AgentDock
              size={size}
              open={open}
              tucked={tucked}
              onOpen={toMessageBox}
              suggestion={kept && { ...kept, onUndo: undo, onKeep: keep }}
              onPutBack={showing ? putBack : null}
              notice={line ?? (notice ? droppedLine(notice.dropped) : (kept?.line ?? null))}
              saved={saved}
              notes={notes ? "shown" : drawsNotes ? "drawn" : null}
              onPage={onPage}
              inDock={where === "dock" ? <PieceList arrangement={arrangement} /> : null}
            />
          </section>
        </AgentBar>
        <button
          ref={logo}
          type="button"
          data-agent-logo=""
          aria-label={label}
          title={label}
          aria-expanded={onPage ? undefined : open && !tucked}
          aria-controls={onPage ? undefined : DOCK_ID}
          onClick={(e) => (press === "map" ? toMap(e) : press === "close" ? close() : toMessageBox())}
          className="agent-logo"
        >
          <LivingLogo size={96} state={state} glow={page === "loading"} />
        </button>
      </div>
    </div>
  );
}
