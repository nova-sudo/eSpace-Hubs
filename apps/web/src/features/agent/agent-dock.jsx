"use client";

/**
 * The agent's box in the middle of the bar, and what stands above it while it
 * is in use: the current exchange, what can be done with the thing the agent
 * put on the page, the kinds of message and the ready-made asks. It isn't a
 * chat log: earlier questions are behind the Earlier button.
 *
 * The bar (how wide the box is, how it opens, where the logo is) and
 * everything on the page belong to the shell's agent-presence.jsx, which hands
 * over
 *   size        "shut" (on the map), "rest" or "open"
 *   open        it is in use, or something is showing
 *   tucked      something is showing, but the person went on to use the page
 *   onOpen      opens it, ready to type in
 *   suggestion  a move waiting: `{ ready, saving, onUndo, onKeep }`, or null
 *   onPutBack   gives the page back, or null when nothing is showing
 *   notice      a line about what just happened to a suggestion
 *   saved       a line about what was just saved, for as long as it should show
 *   inDock      the pieces, where the page has no room for them
 *   notes       the page draws the questions and replies (AgentNotes): "drawn", or "shown" once it has some
 *   onPage      the page is the conversation, and this its input
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { History, Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { pickTurn } from "./agent-store";
import { BoxInput } from "./box-input";
import { SAVED_MS, boxTone, quickAnswer, restLabel, savedEntry } from "./box-state";
import { currentStep, shownExchange } from "./conversation";
import { Exchange } from "./exchange";
import { HistoryList } from "./history-list";
import { FOCUS, ModeChips } from "./mode-chips";
import { useShownExchangeId } from "./presence-flags";
import { STILL, usePrompt } from "./use-prompt";
import { useAgent } from "./use-agent";

/** A button that stands on the page itself. */
const FLOATS = "h-[44px] bg-card px-4 shadow-[var(--shadow-float),0_0_0_1px_var(--line)] hover:bg-card-alt hover:opacity-100";
const PANEL = "rounded-[24px] bg-card p-2 shadow-[var(--shadow-float),0_0_0_1px_var(--line)]";
const LINE = "rounded-[22px] bg-card px-4 py-2.5 text-center text-[13px] font-semibold leading-[1.45] text-fg shadow-[var(--shadow-float),0_0_0_1px_var(--line)]";

/** "Saved", for a moment after an answer that saved an entry. */
function useJustSaved(turn) {
  const [id, setId] = useState(null);
  const was = useRef(null);
  useEffect(() => {
    const ran = was.current === "running";
    was.current = turn?.status;
    if (!ran || !savedEntry(turn)) return undefined;
    setId(turn.id);
    const timer = setTimeout(() => setId(null), SAVED_MS);
    return () => clearTimeout(timer);
    // Only the end of a run counts.
  }, [turn?.id, turn?.status]);
  return id !== null && id === turn?.id && turn.status === "done";
}

function words({ tone, turn, suggestion, saved }) {
  if (tone === "work") return `${currentStep(turn) ?? "Thinking"}…`;
  if (tone === "yes") {
    if (suggestion) return "Not saved yet";
    const title = quickAnswer(turn);
    return title ? `${title}?` : "Needs your answer";
  }
  if (tone === "saved") return saved ?? "Saved";
  if (tone === "fail") return "That didn’t work";
  return null;
}

export function AgentDock({ size, open, tucked = false, onOpen, suggestion = null, onPutBack = null, notice = null, saved = null, inDock = null, notes = null, onPage = false }) {
  const { hub, turns, latest, busy, say, answer, again, stop, reset, clear, cleared, undoClear } = useAgent();
  const [listingWanted, setListing] = useState(false);
  const listing = listingWanted && !tucked && !notes && !onPage;
  const shown = shownExchange(turns, useShownExchangeId());
  const opener = useRef(null);
  const wide = size === "open";
  const using = open && !tucked;
  const justSaved = useJustSaved(latest);

  // The picked row goes with the list, so the focus goes back to what opened it.
  const closeList = useCallback(() => {
    setListing(false);
    opener.current?.focus({ preventScroll: true });
  }, []);
  const pick = (turn) => {
    closeList();
    if (turn.id === shown?.id) return;
    pickTurn(turn);
  };
  const startOver = () => {
    closeList();
    reset();
  };
  const ask = useCallback(
    (...args) => {
      const sent = say(...args);
      if (sent) setListing(false);
      return sent;
    },
    [say],
  );

  // What the box says needs the draft, and the field's hint needs what the box says.
  const [drafting, setDrafting] = useState(false);
  const [heard, setHeard] = useState(false);
  const [about, setAbout] = useState("ask");
  const tone = boxTone({ listening: heard, status: latest?.status, suggestion: Boolean(suggestion), saved: justSaved || Boolean(saved), drafting, open: wide, mode: about });
  const line = words({ tone, turn: latest, suggestion, saved });
  const prompt = usePrompt({ hub, onSend: ask, onStop: stop, busy, active: open, hinting: wide, placeholder: turns.length ? "Ask something else" : undefined, line });
  const { draft, mode, modes, held, message, voice } = prompt;
  useEffect(() => setDrafting(draft.trim() !== ""), [draft]);
  useEffect(() => setHeard(voice.listening), [voice.listening]);
  useEffect(() => setAbout(mode.id), [mode.id]);

  /** The button goes with the line it is on. On touch the focus isn't moved, or the keyboard would come up. */
  const bringBack = () => {
    if (window.matchMedia("(pointer: fine)").matches) prompt.input.current?.focus({ preventScroll: true });
    undoClear();
  };

  const news = message || (held ? STILL : cleared ? "Notes cleared." : notice);
  const starters = using && !turns.length && !draft && !cleared ? mode.starters : [];
  const asksAbove = suggestion && tone !== "yes";
  const above = using || Boolean(onPutBack && !suggestion) || Boolean(open && notice);

  return (
    <>
      <div className="agent-tray" data-on={above} inert={!above || undefined}>
        {listing ? (
          <div className={PANEL}>
            <HistoryList turns={turns} shownId={shown?.id} disabled={busy} onPick={pick} onStartOver={startOver} onClose={closeList} />
          </div>
        ) : null}
        {/* Out of use, everything is hidden and not removed: a half-filled form is still there. */}
        {(shown && !notes && !onPage) || inDock ? (
          <div className={cn(PANEL, "w-full", (listing || !using) && "hidden")}>
            <Exchange turn={notes ? null : shown} latest={shown === latest} inDock={inDock} onSay={ask} onAnswer={answer} onRetry={again} />
          </div>
        ) : null}
        <p role="status" className={news ? LINE : "sr-only"}>
          {news}
        </p>
        {starters.length ? (
          <div className="flex flex-wrap justify-center gap-1.5">
            {starters.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => ask(s)}
                className={cn("min-h-[44px] rounded-full bg-card px-4 text-[13.5px] font-semibold text-fg shadow-[var(--shadow-float),0_0_0_1px_var(--line)] transition-colors hover:bg-card-alt", FOCUS)}
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {using && cleared ? (
            <Button variant="soft" size="lg" className={FLOATS} onClick={bringBack}>
              Undo
            </Button>
          ) : null}
          {using && asksAbove ? (
            <>
              <Button variant="soft" size="lg" className={FLOATS} disabled={suggestion.saving} onClick={suggestion.onUndo}>
                Undo
              </Button>
              <Button size="lg" className="h-[44px] px-4 shadow-[var(--shadow-float),0_0_0_1px_var(--line)]" disabled={!suggestion.ready || suggestion.saving} onClick={suggestion.onKeep}>
                {suggestion.saving ? "Saving…" : "Keep"}
              </Button>
            </>
          ) : null}
          {onPutBack && !suggestion ? (
            <Button variant="soft" size="lg" className={FLOATS} onClick={onPutBack}>
              Put it back
            </Button>
          ) : null}
          {using ? <ModeChips floating modes={modes} mode={mode} onPick={prompt.pick} /> : null}
          {!using || !turns.length ? null : onPage ? (
            <Button variant="soft" size="lg" className={FLOATS} onClick={reset}>
              <Plus size={16} aria-hidden="true" />
              Start over
            </Button>
          ) : notes ? (
            <Button variant="soft" size="lg" className={FLOATS} onClick={clear}>
              Clear notes
            </Button>
          ) : (
            <Button ref={opener} variant="soft" size="lg" className={FLOATS} aria-expanded={listing} onClick={() => setListing((v) => !v)}>
              <History size={16} aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Earlier</span>
            </Button>
          )}
        </div>
      </div>
      <div className="agent-box" data-tone={tone}>
        {/* The logo beside it does the same, and is what a keyboard and a screen reader get. */}
        <button type="button" tabIndex={-1} aria-hidden="true" className="agent-rest" inert={wide || undefined} onClick={onOpen}>
          {restLabel(tone)}
        </button>
        <BoxInput
          inert={!wide || undefined}
          prompt={prompt}
          tone={tone}
          busy={busy}
          onFocus={tucked ? onOpen : undefined}
          onStop={stop}
          onRetry={again}
          onAnswer={suggestion || !quickAnswer(latest) ? null : answer}
          suggestion={suggestion}
        />
        <p role="status" className="sr-only">
          {tone === "saved" ? line : ""}
        </p>
      </div>
    </>
  );
}
