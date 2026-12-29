"use client";

/**
 * One conversation per tab, shared by whatever shows it. Kept in memory while
 * the person moves between pages and in sessionStorage across a reload; it
 * goes when the tab closes or they sign out, because it can hold team data.
 */

import { useSyncExternalStore } from "react";
import { apiPost } from "@/lib/api-client";
import { announceAgentChange } from "@/lib/agent-changes";
import { afterWords, applyArrangement, clearArrangement, clearNotice, describeShowing, editPiece, getArrangement, getDrawsNotes } from "@/lib/arrangement";
import {
  applyEvent,
  arrangeFromEvent,
  closeNote,
  continueTurn,
  editContent,
  emptyConversation,
  onlyWords,
  replayTurn,
  failTurn,
  markUndone,
  runInput,
  startTurn,
  stopTurn,
} from "./conversation";
import { noteArrival } from "./arrivals";
import { pageContext } from "./page-context";
import { readEventStream } from "./event-stream";
import { viewsFor } from "./view-edits";
import { conversationOnPage, showExchange, shownExchangeId } from "./presence-flags";

const KEY = "espace-devhub:agent";
const EMPTY = emptyConversation("");
const OFFLINE = "I couldn't reach the server. Check your connection and try again.";
const CUT_OFF = "The connection was lost before I finished. Try again.";

let conversation = null;
let running = null;
/** What Clear notes took away: `{ conversation, shownId }`, in memory only. */
let cleared = null;
const listeners = new Set();

const newId = () => crypto.randomUUID();

function load() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
    // A reload cuts a run off; say so instead of showing it as still working.
    if (saved?.threadId) return stopTurn(saved);
  } catch {
    /* blocked or damaged storage: start fresh */
  }
  return emptyConversation(newId());
}

function get() {
  if (typeof window === "undefined") return EMPTY;
  conversation ??= load();
  return conversation;
}

function set(next) {
  conversation = next;
  for (const l of listeners) l();
}

function save() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(get()));
  } catch {
    /* full or blocked: the conversation still works until a reload */
  }
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useConversation = () => useSyncExternalStore(subscribe, get, () => EMPTY);

/** Start over, with no way back. Also what signing out does. */
export function resetConversation() {
  running?.abort();
  running = null;
  cleared = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing saved */
  }
  showExchange(null);
  clearArrangement();
  set(emptyConversation(newId()));
}

/** Clear the notes. They can come back until something else is asked. */
export function clearNotes() {
  const was = { conversation: stopTurn(get()), shownId: shownExchangeId() };
  resetConversation();
  cleared = was;
  for (const l of listeners) l();
}

export const canUndoClear = () => cleared !== null;
export const useCanUndoClear = () => useSyncExternalStore(subscribe, canUndoClear, () => false);

/** The notes again, with what the picked one had on the page. A move that was waiting stays dropped. */
export function undoClear() {
  if (!cleared) return;
  const { conversation: was, shownId } = cleared;
  cleared = null;
  set(was);
  save();
  const turn = was.turns.find((t) => t.id === shownId);
  if (turn) pickTurn(turn);
}

if (typeof window !== "undefined") {
  window.addEventListener("auth:user-storage-cleared", resetConversation);
}

async function run(hub, resume) {
  const controller = new AbortController();
  running = controller;
  const mine = () => running === controller;
  const turnId = get().turns.at(-1).id;
  const showing = describeShowing(getArrangement());
  const views = viewsFor(getArrangement().pieces, get().turns);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    const res = await apiPost("/agent/run", runInput(get(), { runId: newId(), hub, timeZone, resume, showing, views, ...pageContext(window.location.pathname, window.location.search) }), {
      signal: controller.signal,
      headers: { Accept: "text/event-stream" },
      stream: true,
    });
    if (!mine()) return;
    if (!res.ok) {
      set(failTurn(get(), res.error.message));
      return;
    }
    await readEventStream(res.data, (event) => {
      if (!mine()) return;
      noteArrival(event);
      set(applyEvent(get(), event));
      // A page that is the conversation shows its cards in it.
      if (!conversationOnPage()) applyArrangement((s) => arrangeFromEvent(s, turnId, event));
    });
    if (mine() && get().turns.at(-1)?.status === "running") set(failTurn(get(), CUT_OFF));
    // The page shows what the picked note is about, and this one is only words.
    if (mine() && getDrawsNotes() && onlyWords(get().turns.at(-1))) applyArrangement(afterWords);
  } catch {
    if (mine()) set(failTurn(get(), OFFLINE));
  } finally {
    // Even when the answer was lost or stopped: the change may have been saved.
    if (resume?.some((r) => r.payload.approved)) announceAgentChange();
    if (mine()) {
      running = null;
      save();
    }
  }
}

export const isRunning = () => running !== null;

/**
 * Say something to the agent. Returns false while it is still answering.
 * `intent` tells it how the message was meant (agent-modes.js).
 */
export function send(text, { hub, voice = false, intent = null }) {
  const said = text.trim();
  if (!said || running) return false;
  const id = newId();
  cleared = null;
  set(startTurn(get(), { id, text: said, voice, intent }));
  showExchange(id);
  clearNotice();
  void run(hub);
  return true;
}

export function stop() {
  running?.abort();
  running = null;
  set(stopTurn(get()));
  save();
}

/** Show an earlier answer again, with what it put on the page. A move that was waiting is dropped, and the dock says so. */
export function pickTurn(turn) {
  const waiting = getArrangement().suggestion;
  showExchange(turn.id);
  applyArrangement(() => ({ ...replayTurn(turn), notice: waiting?.status === "waiting" ? { dropped: waiting.to } : null }));
}

/** Take an answer's note off Home. */
export function closeTurnNote(id) {
  set(closeNote(get(), id));
  if (shownExchangeId() === id) showExchange(null);
  save();
}

/** Answer everything the agent is waiting to change. */
export function answerApproval(approved, { hub }) {
  const turn = get().turns.at(-1);
  if (running || turn?.status !== "waiting") return;
  showExchange(turn.id);
  const resume = turn.interrupts.map((i) => ({ interruptId: i.id, status: "resolved", payload: { approved } }));
  set(continueTurn(get()));
  void run(hub, resume);
}

/**
 * Pick a failed turn up again. An approval is never sent twice: the change
 * may already be saved, so the agent is told that it was interrupted.
 */
export function retry({ hub }) {
  if (running) return;
  const c = get();
  const last = c.messages.at(-1);
  const next = last?.role === "assistant" ? { ...c, messages: [...c.messages, { id: newId(), role: "user", content: "Please go on." }] } : c;
  set(continueTurn(next));
  showExchange(c.turns.at(-1).id);
  void run(hub);
}

/** What the person did inside a card, for the agent's next run. The newest note of a card replaces its last one. */
export function noteFromCard(partId, text) {
  const { [partId]: _old, ...others } = get().notes;
  set({ ...get(), notes: { ...others, [partId]: text } });
  save();
}

/** A filter, form or pace the person changed in a view: the page and the conversation both hold it. */
export function editView(old, next) {
  applyArrangement((s) => editPiece(s, old, next));
  set(editContent(get(), old, next));
  save();
}

/** What the person did on the page itself: kept or undid a suggested move. */
export const noteFromPage = (text) => noteFromCard("page", text);

/** The person took a saved entry back with Undo. The agent hears of it with the next question. */
export function noteUndone(partId, { what, goal }) {
  set(markUndone(get(), partId));
  noteFromCard(partId, `Undid the save: the entry "${what}" on "${goal}" is deleted.`);
}
