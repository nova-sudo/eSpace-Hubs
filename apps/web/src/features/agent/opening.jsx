"use client";

/**
 * What the agent opens with before anything is asked: what slipped, was
 * missed or waits, when something did. The server works it out without a
 * model. On the map it is a piece, once a day; where Home is the conversation
 * it stands under the empty page's input.
 */

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui";
import { addCard, applyArrangement, getArrangement, isShowing, revealPage } from "@/lib/arrangement";
import { apiGet } from "@/lib/api-client";
import { AgentView } from "./agent-view";
import { useAgentProfile } from "./use-agent-profile";

export const OPENING = "opening";
/** The day it was last shown. Signing out removes it (features/auth clear-user-storage). */
const KEY = "espace-devhub:agent-opening";
const today = () => new Date().toLocaleDateString("en-CA");
/** The day the server said there was nothing, until a reload. */
let nothing = null;
if (typeof window !== "undefined") {
  window.addEventListener("auth:user-storage-cleared", () => {
    nothing = null;
  });
}

const load = async (hub) => {
  const r = await apiGet(`/agent/opening?hub=${encodeURIComponent(hub)}`);
  return r.ok ? { view: r.data.view } : null;
};

function shownToday() {
  try {
    return localStorage.getItem(KEY) === today();
  } catch {
    return true;
  }
}

/** Puts it on the page. `ready`: the map is up, nobody has asked anything and nothing is showing. */
export function useOpening(hub, ready) {
  useEffect(() => {
    if (!ready || nothing === today() || shownToday()) return undefined;
    let gone = false;
    void load(hub).then((r) => {
      if (gone || !r || isShowing(getArrangement())) return;
      if (!r.view) {
        nothing = today();
        return;
      }
      try {
        localStorage.setItem(KEY, today());
      } catch {
        /* blocked storage: shownToday said so already */
      }
      applyArrangement((s) => addCard(s, { turnId: OPENING, part: { id: OPENING, kind: "view", content: r.view } }));
    });
    return () => {
      gone = true;
    };
  }, [hub, ready]);
}

/** Beside its title: the way to never see it again. */
export function OpeningOff({ onOff = revealPage }) {
  const { setOpening } = useAgentProfile();
  const turn = async (on) => {
    const failed = await setOpening(on);
    if (failed) toast.error(failed);
    return !failed;
  };
  const off = async () => {
    if (!(await turn(false))) return;
    onOff();
    toast("Home won't open with news any more.", { action: { label: "Undo", onClick: () => void turn(true) } });
  };
  return (
    <Button variant="ghost" size="sm" className="shrink-0 max-sm:h-[44px]" onClick={() => void off()}>
      Stop showing this
    </Button>
  );
}

/** For a home that is the conversation: the news, and a way to change it. */
export function useOpeningView(hub) {
  const [view, setView] = useState(null);
  useEffect(() => {
    let gone = false;
    void load(hub).then((r) => !gone && setView(r?.view ?? null));
    return () => {
      gone = true;
    };
  }, [hub]);
  return [view, setView];
}

const BELOW = "agent-opening";

/** The input fills the middle of the window, so this says what is under it. */
export function OpeningLine({ view }) {
  if (!view) return null;
  return (
    <p className="mb-5 flex flex-wrap items-center justify-center gap-x-1 text-center text-[14.5px] text-muted-fg">
      {view.title}
      <Button variant="ghost" size="sm" className="max-sm:h-[44px]" onClick={() => document.getElementById(BELOW)?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}>
        Show it
      </Button>
    </p>
  );
}

export function OpeningBelow({ view, setView, onSay }) {
  if (!view) return null;
  return (
    <div id={BELOW} className="mx-auto mt-10 w-full max-w-[720px] scroll-mt-24">
      <AgentView id={OPENING} content={view} onSay={onSay} onEdit={(_old, next) => setView(next)} actions={<OpeningOff onOff={() => setView(null)} />} />
    </div>
  );
}
