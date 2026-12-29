/**
 * The conversation as pure data, built from the AG-UI events the agent
 * streams. Two views of the same thing:
 *
 *   turns     what the person sees: what they said, then the parts that came
 *             back (text, steps, UI), in order
 *   messages  what is sent back to the agent on the next run (AG-UI messages)
 *
 * What it shows goes on the page: `arrangeFromEvent` and `replayTurn` turn it
 * into the page's arrangement (lib/arrangement.js).
 */

import { EMPTY, addCard, arrange } from "@/lib/arrangement";

export const emptyConversation = (threadId) => ({ threadId, turns: [], messages: [], notes: {} });

const lastTurn = (c) => c.turns.at(-1);
const updateTurn = (c, change) => ({ ...c, turns: [...c.turns.slice(0, -1), { ...lastTurn(c), ...change }] });
const addPart = (c, part) => updateTurn(c, { parts: [...lastTurn(c).parts, part] });
const updatePart = (c, id, change) =>
  updateTurn(c, { parts: lastTurn(c).parts.map((p) => (p.id === id ? { ...p, ...change(p) } : p)) });

function updateAssistant(c, id, change) {
  const found = c.messages.some((m) => m.id === id);
  const messages = found ? c.messages : [...c.messages, { id, role: "assistant" }];
  return { ...c, messages: messages.map((m) => (m.id === id ? { ...m, ...change(m) } : m)) };
}

const changeCall = (c, toolCallId, change) => ({
  ...c,
  messages: c.messages.map((m) =>
    m.toolCalls?.some((t) => t.id === toolCallId)
      ? { ...m, toolCalls: m.toolCalls.map((t) => (t.id === toolCallId ? change(t) : t)) }
      : m,
  ),
});

const toolMessage = (id, toolCallId, content) => ({ id, role: "tool", toolCallId, content });

/**
 * What the person did in cards and on the page since they last wrote. It goes
 * with the next message and only with that one (`turn.did`): told again later,
 * it would read as something they just did.
 */
const newNotes = (c) => Object.values(c.notes).slice(-10);

/** The person said something. An approval still waiting is answered with "no". */
export function startTurn(c, { id, text, voice = false, intent = null }) {
  const turn = lastTurn(c);
  const skipped = (turn?.status === "waiting" ? turn.interrupts : []).map((i) =>
    toolMessage(`skip:${i.toolCallId}`, i.toolCallId, "Not run: the user moved on without confirming."),
  );
  const base = skipped.length ? updateTurn(c, { status: "done", interrupts: [] }) : c;
  // A question that failed may never have reached the agent, so its notes go again.
  const unsent = turn?.status === "error" ? (turn.did ?? []) : [];
  return {
    ...base,
    notes: {},
    turns: [...base.turns, { id, text, voice, intent, did: [...unsent, ...newNotes(c)], status: "running", parts: [], interrupts: [], error: null }],
    messages: [...base.messages, ...skipped, { id, role: "user", content: text }],
  };
}

/** The same turn goes on: after an approval, or a retry. */
export const continueTurn = (c) =>
  updateTurn({ ...c, notes: {} }, { status: "running", interrupts: [], error: null, did: [...(lastTurn(c).did ?? []), ...newNotes(c)] });

export const stopTurn = (c) => (lastTurn(c)?.status === "running" ? updateTurn(c, { status: "stopped" }) : c);

export const failTurn = (c, message) => updateTurn(c, { status: "error", error: message });

export function applyEvent(c, e) {
  switch (e.type) {
    case "TEXT_MESSAGE_START":
      return addPart(
        updateAssistant(c, e.messageId, () => ({ content: "" })),
        { id: e.messageId, kind: "text", text: "" },
      );
    case "TEXT_MESSAGE_CONTENT":
      return updatePart(
        updateAssistant(c, e.messageId, (m) => ({ content: (m.content ?? "") + e.delta })),
        e.messageId,
        (p) => ({ text: p.text + e.delta }),
      );
    case "TOOL_CALL_START":
      return addPart(
        updateAssistant(c, e.parentMessageId, (m) => ({
          toolCalls: [
            ...(m.toolCalls ?? []),
            { id: e.toolCallId, type: "function", function: { name: e.toolCallName, arguments: "" } },
          ],
        })),
        { id: e.toolCallId, kind: "step", title: e.metadata?.title ?? "Working on it", done: false },
      );
    case "TOOL_CALL_ARGS":
      return changeCall(c, e.toolCallId, (t) => ({
        ...t,
        function: { ...t.function, arguments: t.function.arguments + e.delta },
      }));
    case "TOOL_CALL_RESULT":
      return updatePart(
        { ...c, messages: [...c.messages, toolMessage(e.messageId, e.toolCallId, e.content)] },
        e.toolCallId,
        // A change they allowed that wasn't made: the step says so itself, whatever the agent goes on to say.
        // One it can take back keeps what Undo would delete.
        () => ({ done: true, ...(e.metadata?.failed ? { failed: e.metadata.failed } : {}), ...(e.metadata?.undo ? { undo: e.metadata.undo } : {}) }),
      );
    case "ACTIVITY_SNAPSHOT": {
      const part = { id: e.messageId, kind: e.activityType, content: e.content };
      return lastTurn(c).parts.some((p) => p.id === e.messageId)
        ? updatePart(c, e.messageId, () => part)
        : addPart(c, part);
    }
    case "RUN_FINISHED":
      return e.outcome?.type === "interrupt"
        ? updateTurn(c, { status: "waiting", interrupts: e.outcome.interrupts })
        : updateTurn(c, { status: "done" });
    case "RUN_ERROR":
      return failTurn(c, e.message);
    default:
      return c;
  }
}

/** Turns whose tool results are sent back whole; older ones only need their gist. */
const WHOLE_TURNS = 3;
const GIST_CHARS = 1500;

/** The AG-UI `RunAgentInput` for the next run. `showing` says what the agent has on the page now. */
export function runInput(c, { runId, hub, timeZone, resume, page, goalId, showing, views = [] }) {
  const recent = new Set(c.turns.slice(-WHOLE_TURNS).map((t) => t.id));
  const intent = lastTurn(c)?.intent;
  const notes = (lastTurn(c)?.did ?? []).map((value) => ({ description: "The user did this in the app just before this message", value }));
  const context = [
    ...notes,
    ...(intent ? [{ description: "How the user's last message was meant", value: intent }] : []),
    ...(showing ? [{ description: "What the page is showing now", value: showing }] : []),
  ];
  let whole = false;
  const messages = c.messages.map((m) => {
    if (m.role === "user" && recent.has(m.id)) whole = true;
    if (m.role !== "tool" || whole || m.content.length <= GIST_CHARS) return m;
    return { ...m, content: `${m.content.slice(0, GIST_CHARS)}\n[Shortened: this is from earlier in the conversation. Call the tool again for current data.]` };
  });
  return {
    threadId: c.threadId,
    runId,
    messages,
    tools: [],
    state: {},
    context,
    forwardedProps: { hub, timeZone, voice: lastTurn(c)?.voice ?? false, ...(page ? { page } : {}), ...(goalId ? { goalId } : {}), ...(views.length ? { views } : {}) },
    ...(resume ? { resume } : {}),
  };
}

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** A list item ends like a sentence, so items don't run into each other. */
function asSentence(line) {
  const said = line.replace(BULLET, "").trim();
  return BULLET.test(line) && !/[.!?:;]$/.test(said) ? `${said}.` : said;
}

const wordsOf = (text) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
/** From this share of its words said again later, a text is a repeat. */
const REPEAT = 0.7;

function saysAgain(later, earlier) {
  const [a, b] = [wordsOf(earlier), wordsOf(later)];
  const missing = [...a].filter((w) => !b.has(w));
  // A number that isn't said again is news.
  return missing.length <= a.size * (1 - REPEAT) && !missing.some((w) => /\p{N}/u.test(w));
}

/**
 * What the agent says in an answer. It sometimes writes a line, looks
 * something up and then writes the same line again: only the later one stays.
 */
export function saidParts(parts) {
  const said = parts.filter((p) => p.kind === "text" && p.text);
  return said.filter((p, i) => !said.slice(i + 1).some((later) => saysAgain(later.text, p.text)));
}

/** What is read aloud after a spoken question: the turn's text, without markup. */
export function spokenText(turn) {
  return saidParts(turn.parts)
    .map((p) => p.text.split("\n").map(asSentence).filter(Boolean).join(" "))
    .concat(turn.parts.filter((p) => p.kind === "choices" && p.content.question).map((p) => p.content.question))
    .join(" ")
    .replace(/[*_`#]/g, "")
    .trim();
}

/** The step to name while the agent works, or null once something newer is on screen. */
export function currentStep(turn) {
  const last = turn.parts.at(-1);
  return last?.kind === "step" ? last.title : null;
}

/** What the agent brings forward to look at, as opposed to what it says. */
export const isCard = (p) => p.kind === "mcp-apps" || p.kind === "view";

const place = (state, turnId, part) => {
  if (part.kind === "arrange") return arrange(state, { turnId, content: part.content });
  return isCard(part) ? addCard(state, { turnId, part }) : state;
};

/** The page's arrangement after one event of a run. Words, choices and links change nothing on it. */
export const arrangeFromEvent = (state, turnId, e) =>
  e.type === "ACTIVITY_SNAPSHOT" ? place(state, turnId, { id: e.messageId, kind: e.activityType, content: e.content }) : state;

/** An earlier answer's arrangement again. A move it suggested is old news and isn't offered twice. */
export function replayTurn(turn) {
  return turn.parts.reduce((state, part) => {
    if (part.kind !== "arrange") return place(state, turn.id, part);
    const pieces = part.content.pieces.map(({ move_to: _old, ...p }) => p);
    return place(state, turn.id, { ...part, content: { ...part.content, pieces } });
  }, EMPTY);
}

const unfinished = (turn) => turn?.status === "running" || turn?.status === "waiting";

/** The turns that have a note on Home: all but the ones the person closed. */
export const openNotes = (c) => c.turns.filter((t) => !c.closed?.includes(t.id));

/** Take a finished turn's note off the page. The conversation the agent reads stays whole. */
export const closeNote = (c, id) =>
  c.turns.some((t) => t.id === id && !unfinished(t)) ? { ...c, closed: [...(c.closed ?? []), id] } : c;

/** The person took a saved entry back: its step says so, on whichever turn it is. */
export const markUndone = (c, partId) => ({
  ...c,
  turns: c.turns.map((t) => ({ ...t, parts: t.parts.map((p) => (p.id === partId && p.undo ? { ...p, undo: { ...p.undo, done: true } } : p)) })),
});

/** The person changed a view themselves: whichever turn holds it now holds the new one. */
export const editContent = (c, old, next) => ({
  ...c,
  turns: c.turns.map((t) => (t.parts.some((p) => p.content === old) ? { ...t, parts: t.parts.map((p) => (p.content === old ? { ...p, content: next } : p)) } : t)),
});

/** It put something on the page. */
export const bringsPage = (turn) => turn.parts.some((p) => p.kind === "arrange" || isCard(p));

/** Answered, with nothing for the page to show. */
export const onlyWords = (turn) => turn?.status === "done" && !bringsPage(turn);

/** What pressing a note does: "pick", "unpick" or nothing. `showing`: something is on the page. */
export function pressNote(turn, { shownId, locked, showing }) {
  if (turn.id !== shownId) return locked ? null : "pick";
  // The page may have been left or cleared since it was picked.
  if (bringsPage(turn)) return showing ? null : "pick";
  return locked ? null : "unpick";
}

/** An earlier answer can't take the page while one is coming or needs the person. */
export const canPick = (turns) => !unfinished(turns.at(-1));

/** The exchange the dock shows: the one asked for, else one that still needs the person or is still coming. */
export function shownExchange(turns, id) {
  const last = turns.at(-1);
  return turns.find((t) => t.id === id) ?? (unfinished(last) ? last : null);
}

/**
 * The parts in the order they are shown. The agent can only comment on a card
 * after it has read the data behind it, but a tall card would push that
 * comment off the screen, so the words go above the cards they follow.
 * A page linked more than once is one link, the last.
 */
export function shownParts(parts) {
  const shown = [];
  const links = new Map(parts.filter((p) => p.kind === "page").map((p) => [p.content.page, p]));
  const said = new Set(saidParts(parts));
  for (const part of parts) {
    if (part.kind === "step" && !part.failed && !part.undo) continue;
    if (part.kind === "text" && part.text && !said.has(part)) continue;
    if (part.kind === "page" && links.get(part.content.page) !== part) continue;
    let at = shown.length;
    if (part.kind === "text") while (at > 0 && isCard(shown[at - 1])) at--;
    shown.splice(at, 0, part);
  }
  return shown;
}
