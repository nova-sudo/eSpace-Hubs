"use client";

/**
 * The agent, present on every page of a hub that has one: its logo, and the
 * dock that opens out of it. Mounted once per hub, in app/[hub]/layout.jsx and
 * not in <AppShell>, because each page brings its own AppShell: up here the
 * logo survives a change of page and can travel, a spoken answer is heard to
 * its end, and a half-typed message is still there on the next page.
 *
 * The logo toggles the dock. On a wide screen an open conversation is not a
 * panel over the page but part of it: the chat takes the left third, the page
 * moves into the other two thirds, and what the agent shows lies over the
 * page there (features/agent AgentStage). Where the page itself is the conversation
 * (features/agent AgentHome) there is no dock, and the logo leads to its input.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { LivingLogo, useReportedLogoRaised, useReportedPageStatus } from "@/components/ui";
import {
  AgentDock,
  AgentStage,
  stageTurn,
  useAgentListening,
  useConversation,
  useConversationOnPage,
  useSpokenAnswers,
  useStagedTurnId,
} from "@/features/agent";
import { hasAgentHome, useActiveHub } from "@/features/hubs";
import { logoPlace, logoState } from "./agent-place";
import { useArrival, useGoing } from "./leave-page";

const DOCK_ID = "agent-dock";

/** Focus the message field, except on touch, where it would throw the keyboard up. */
function focusInput(root, fallback) {
  const fine = window.matchMedia("(pointer: fine)").matches;
  const target = fine || !fallback ? root?.querySelector("[data-agent-input]") : fallback;
  target?.focus({ preventScroll: Boolean(fallback) });
}

export function AgentPresence() {
  const hub = useActiveHub();
  return hasAgentHome(hub?.id) ? <Presence key={hub.id} home={`/${hub.id}`} /> : null;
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

/** Room for a chat column beside the page. Matches the 960px rules in globals.css. */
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

function Presence({ home }) {
  const pathname = usePathname();
  const going = useGoing();
  const page = useReportedPageStatus();
  const raised = useReportedLogoRaised();
  const listening = useAgentListening();
  const onPage = useConversationOnPage();
  const { turns } = useConversation();
  const [wanted, setOpen] = useState(false);
  // The conversation (and the cards in it) is only built once it is asked for.
  const [used, setUsed] = useState(false);
  const logo = useRef(null);
  const dock = useRef(null);
  const open = wanted && !onPage;
  const wide = useWide();
  const split = open && wide && turns.length > 0;
  const stagedId = useStagedTurnId();
  const staging = split && Boolean(stageTurn(turns, stagedId));

  useSpokenAnswers();
  useArrival();
  useEffect(() => setOpen(false), [pathname]);

  const onHome = (going.moving ? going.href : pathname) === home;
  const place = logoPlace({
    onHome,
    scrolled: useScrolledAway(onHome),
    talking: turns.length > 0,
    reading: open || onPage,
  });

  // The page makes room for the chat column (globals.css, `.agent-page`).
  useEffect(() => {
    if (!split) return undefined;
    document.documentElement.dataset.agentSplit = "true";
    return () => {
      delete document.documentElement.dataset.agentSplit;
    };
  }, [split]);
  const state = logoState({ page, listening, running: turns.at(-1)?.status === "running" });

  // The dock grows out of, and folds back into, wherever the logo is now.
  const toggle = useCallback((next) => {
    const el = dock.current;
    const at = logo.current?.getBoundingClientRect();
    if (el && at) {
      el.style.transformOrigin = `${at.left + at.width / 2 - el.offsetLeft}px ${at.top + at.height / 2 - el.offsetTop}px`;
    }
    if (next) setUsed(true);
    setOpen(next);
  }, []);
  const close = useCallback(() => {
    toggle(false);
    logo.current?.focus({ preventScroll: true });
  }, [toggle]);

  useEffect(() => {
    if (open) focusInput(dock.current, dock.current);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      // The input keeps Escape while it listens or the agent works; other layers keep their own.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const layer = e.target.closest?.("[role=dialog], [role=menu]");
      if (!layer || layer === dock.current) close();
    };
    const onDown = (e) => {
      // Beside the page the chat stays while the person works in the page.
      if (split) return;
      if (!dock.current?.contains(e.target) && !logo.current?.contains(e.target)) toggle(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, split, close, toggle]);

  // "/" talks to the agent from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      const taken = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable], [role=dialog]");
      if (e.key !== "/" || taken || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (onPage) focusInput(document);
      else toggle(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPage, toggle]);

  return (
    <div className="no-print">
      <div className="agent-scrim" data-open={open && !split} aria-hidden="true" />
      <section className="agent-stage" data-open={staging} inert={!staging || undefined} aria-label="What the agent is showing">
        {used && split ? <AgentStage /> : null}
      </section>
      <div
        ref={dock}
        id={DOCK_ID}
        role="dialog"
        aria-label="Ask the agent"
        tabIndex={-1}
        inert={!open || undefined}
        data-open={open}
        data-place={place}
        data-split={split}
        className="agent-dock rounded-[24px] border border-field-line bg-card p-3 text-fg outline-none focus-within:border-ink sm:p-4"
      >
        {used ? <AgentDock open={open} split={split} /> : null}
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
        aria-expanded={onPage ? undefined : open}
        aria-controls={onPage ? undefined : DOCK_ID}
        onClick={() => (onPage ? focusInput(document) : open ? close() : toggle(true))}
        className="agent-logo"
      >
        <LivingLogo size={96} state={state} glow={page === "loading"} />
      </button>
    </div>
  );
}
