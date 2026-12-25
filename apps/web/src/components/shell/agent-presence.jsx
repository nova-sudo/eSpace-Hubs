"use client";

/**
 * The agent, present on every page of a hub that has one: its logo, and the
 * dock that opens out of it. Mounted once per hub, in app/[hub]/layout.jsx and
 * not in <AppShell>, because each page brings its own AppShell: up here the
 * logo survives a change of page and can travel, a spoken answer is heard to
 * its end, and a half-typed message is still there on the next page.
 *
 * The logo toggles the dock. What the agent shows goes on the page
 * (lib/arrangement.js): Home and Plan rearrange themselves, other pages get it
 * on top of their content. While something is showing the dock stays
 * open with the way back, and the logo stands in it. Once the person uses the
 * page it tucks into a small bar (useMakeWay), so it isn't in their way. The
 * questions and replies are notes on the page (features/agent AgentNotes): Home
 * draws them itself, the others in the place PageContainer gives, where they
 * are put away on every new page. The dock stays beside them with only its
 * input. Where the page itself is
 * the conversation (features/agent AgentHome) there is no dock, and the logo
 * leads to its input.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { LivingLogo, useAnswerPlace, useArrangement, useCanRearrange, useDrawsNotes, useKeepBlocked, useReportedLogoRaised, useReportedPageStatus } from "@/components/ui";
import {
  AgentDock,
  exchangeAfterLeaving,
  noteFromPage,
  openNotes,
  showExchange,
  useAgentListening,
  useConversation,
  useConversationOnPage,
  useSpokenAnswers,
} from "@/features/agent";
import { hasAgentHome, useActiveHub } from "@/features/hubs";
import { arriveOnPage, clearArrangement, getArrangement, getKeepBlocked, hasPieces, isShowing, setSuggestion, subscribeDrop, subscribeReveal } from "@/lib/arrangement";
import { isAgentData, onAgentChange } from "@/lib/agent-changes";
import { shortDate } from "@/lib/date";
import { PageNotes } from "./agent-page-notes";
import { PieceList, TopPieces } from "./agent-pieces";
import { barLabel, dockHas, dockMoment, escapeStep, foldsByItself, isTucked, keepState, logoPlace, logoState, piecesPlace, scrolledByHand, stillTucked, writing } from "./agent-place";
import { useArrival, useGoing } from "./leave-page";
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
  return hasAgentHome(hub?.id) ? <Presence key={hub.id} home={`/${hub.id}`} /> : null;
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

/** Under this the dock would lie over what it talks about. Matches the 960px rules in globals.css. */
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

/**
 * The logo's place in the dock, and how much of the window the dock covers.
 * Read from layout and not from the screen, because the dock scales as it opens.
 */
function useDockSpace(dock, logo, { open, showing, tucked }) {
  // Before paint, so the watcher of the open dock is gone when it shrinks.
  useLayoutEffect(() => {
    const el = dock.current;
    if (!open || !el) return undefined;
    const look = () => {
      // A tucked dock keeps its room: the page must not shift under the press that tucked it.
      if (!tucked) document.documentElement.style.setProperty("--dock-space", `${el.offsetHeight + 40}px`);
      const slot = el.querySelector("[data-logo-slot]");
      if (!slot || !logo.current) return;
      logo.current.style.setProperty("--logo-x", `${el.offsetLeft + slot.offsetLeft + slot.offsetWidth / 2}px`);
      logo.current.style.setProperty("--logo-y", `${el.offsetTop + slot.offsetTop + slot.offsetHeight / 2}px`);
    };
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    window.addEventListener("resize", look);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", look);
    };
  }, [dock, logo, open, showing, tucked]);
  useEffect(() => {
    if (!open) return undefined;
    return () => document.documentElement.style.removeProperty("--dock-space");
  }, [open]);
}

/** The page scrolls by itself to a new answer; this long after one, a scroll says nothing about the person. */
const SETTLES_MS = 1200;

/**
 * Calls `onUse` when the person uses the page rather than the dock or a note: a press,
 * scrolling it, or the keyboard's focus. What happens inside a card's frame
 * isn't seen out here, only that the frame took the focus or the page scrolled.
 */
function useMakeWay(on, dock, logo, arrangement, onUse) {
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
    const outside = (el) => !dock.current?.contains(el) && !logo.current?.contains(el) && !el.closest?.("[data-agent-notes]");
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
  }, [on, dock, logo, onUse]);
}

function Presence({ home }) {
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
  const arrangement = useArrangement();
  const canRearrange = useCanRearrange();
  const [wanted, setOpen] = useState(false);
  // The conversation (and the cards in it) is only built once it is asked for.
  const [used, setUsed] = useState(false);
  // What came of a suggestion, until the next question.
  const [line, setLine] = useState(null);
  const logo = useRef(null);
  const dock = useRef(null);
  const wide = useWide();
  const showing = isShowing(arrangement) && !onPage;
  const drawsNotes = useDrawsNotes();
  const answerPlace = useAnswerPlace();
  // Every new page opens at its full width, with the notes put away.
  const [away, setAway] = useState(true);
  const notes = drawsNotes && !(answerPlace && away) && openNotes(conversation).length > 0;
  const stays = dockHas({ showing, notes });
  const open = (wanted || stays) && !onPage;
  const where = piecesPlace({ pieces: hasPieces(arrangement), onPage, canRearrange, hasPlace: answerPlace !== null });
  const { suggestion, notice } = arrangement;
  const [tuckedAt, setTuckedAt] = useState(null);
  const now = dockMoment(latest, notes);
  const tucked = isTucked({ showing: stays, listening, tuckedAt, now });
  const kept = keepState(suggestion, useKeepBlocked());

  useSpokenAnswers();
  useArrival();
  useDockSpace(dock, logo, { open, showing: stays, tucked });
  useMakeWay(stays && !tucked, dock, logo, arrangement, useCallback(() => setTuckedAt(now), [now]));
  useEffect(() => setTuckedAt((at) => (stays ? stillTucked(at, now) : null)), [stays, now]);
  // Coming back to notes that are already there, nobody asked for the dock.
  const moment = useRef(null);
  moment.current = latest?.status === "running" ? null : now;
  useLayoutEffect(() => {
    if (notes && !dock.current?.contains(document.activeElement)) setTuckedAt(moment.current);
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
    if (exchangeAfterLeaving(latest)) setAway(false);
  }, [latest]);
  // The page's end stays clear of the dock (globals.css).
  const busy = notes || where === "top";
  useLayoutEffect(() => {
    if (!answerPlace) return undefined;
    answerPlace.dataset.busy = String(busy);
    return () => delete answerPlace.dataset.busy;
  }, [answerPlace, busy]);
  /** Fold the dock, unless a message is half typed. */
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
  // On a phone the open box would lie over the action whose date it suggests; its bar has Undo and Keep.
  const suggests = notes && Boolean(suggestion);
  useEffect(() => {
    if (suggests && window.innerWidth < 640) fold();
  }, [suggests, fold]);
  useEffect(() => {
    if (open) setUsed(true);
  }, [open]);
  useEffect(() => setLine(null), [latest?.id]);

  // Before the new page is painted, so it never shows the last one's pieces.
  const last = useRef(latest);
  last.current = latest;
  useLayoutEffect(() => {
    sayDropped(arriveOnPage(pathname), "The user left the page");
    showExchange(exchangeAfterLeaving(last.current));
    setLine(null);
    setOpen(false);
    setAway(!exchangeAfterLeaving(last.current));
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

  const onHome = (going.moving ? going.href : pathname) === home;
  const place = logoPlace({
    onHome,
    scrolled: useScrolledAway(onHome),
    talking: turns.length > 0,
    reading: open || onPage,
    showing: stays,
  });

  const state = logoState({ page, listening, running: latest?.status === "running" });

  // The dock grows out of, and folds back into, wherever the logo is now.
  const toggle = useCallback((next) => {
    const el = dock.current;
    const at = logo.current?.getBoundingClientRect();
    if (el && at) {
      el.style.transformOrigin = `${at.left + at.width / 2 - el.offsetLeft}px ${at.top + at.height / 2 - el.offsetTop}px`;
    }
    setOpen(next);
  }, []);
  const close = useCallback(() => {
    toggle(false);
    logo.current?.focus({ preventScroll: true });
  }, [toggle]);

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

  /** The page as it was. The dock stays, empty, unless it was tucked away. */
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
    if (isShowing(getArrangement()) && still) setLine(said);
    else toast(said);
    if (r.status === "kept") noteFromPage(`The user kept the move of action ${move.actionId} to ${move.to}. It is saved.`);
    if (r.status === "changed") noteFromPage(`The move of action ${move.actionId} to ${move.to} was not saved: ${r.line}`);
  }, []);

  // Opened by the person, and not by an answer arriving while they type elsewhere.
  useEffect(() => {
    if (wanted) focusInput(dock.current, dock.current);
  }, [wanted]);

  useEffect(() => {
    if (!open) return undefined;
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
      if (!dock.current?.contains(e.target) && !logo.current?.contains(e.target)) toggle(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, showing, notes, stays, now, close, putBack, toggle]);

  const toMessageBox = useCallback(() => {
    if (onPage) focusInput(document);
    else if (tucked) untuck();
    else if (open) focusInput(dock.current);
    else toggle(true);
  }, [onPage, open, tucked, untuck, toggle]);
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

  const slot = (name) => (onPage ? null : answerPlace?.querySelector(`[data-${name}-slot]`));

  return (
    <div className="no-print">
      {slot("notes") ? createPortal(<PageNotes away={away} onAway={setAway} />, slot("notes")) : null}
      {slot("pieces") ? createPortal(<TopPieces arrangement={arrangement} showing={where === "top"} />, slot("pieces")) : null}
      <p aria-live="polite" className="sr-only">
        {where ? showingLine(arrangement) : ""}
      </p>
      <div
        ref={dock}
        id={DOCK_ID}
        role="dialog"
        aria-label="Ask the agent"
        tabIndex={-1}
        inert={!open || undefined}
        data-open={open}
        data-place={place}
        data-tucked={tucked}
        data-notes={notes}
        className="agent-dock rounded-[24px] border border-field-line bg-card p-3 text-fg outline-none focus-within:border-ink sm:p-4"
      >
        {used || open ? (
          <AgentDock
            open={open}
            tucked={tucked ? { label: (turn) => barLabel(turn, notes), onOpen: untuck } : null}
            suggestion={kept && { ...kept, onUndo: undo, onKeep: keep }}
            onPutBack={showing ? putBack : null}
            notice={line ?? (notice ? droppedLine(notice.dropped) : (kept?.line ?? null))}
            notes={notes ? "shown" : drawsNotes ? "drawn" : null}
            inDock={where === "dock" ? <PieceList arrangement={arrangement} /> : null}
          />
        ) : null}
      </div>
      <button
        ref={logo}
        type="button"
        data-agent-logo=""
        data-place={place}
        data-raised={raised}
        data-on-page={onPage}
        data-open={open}
        aria-label="Ask the agent"
        aria-expanded={onPage ? undefined : open && !tucked}
        aria-controls={onPage ? undefined : DOCK_ID}
        onClick={() => (onPage ? focusInput(document) : tucked ? untuck() : stays ? focusInput(dock.current) : open ? close() : toggle(true))}
        className="agent-logo"
      >
        <LivingLogo size={96} state={state} glow={page === "loading"} />
      </button>
    </div>
  );
}
