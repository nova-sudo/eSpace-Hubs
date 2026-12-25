# Sticky notes on Home — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the dev Home, each question and its reply become a sticky note beside the goals, so the dock no longer covers the page to show an answer.

**Architecture:** A note is a turn the conversation already keeps. `features/agent` draws the notes and works out where they stand; Home gives them a place through a renderer the shell sets (as it does for pieces) and lays its middle out in the room they leave. The dock on Home keeps only the input.

**Tech Stack:** Next.js 16 / React 19 (JSX), Tailwind v4 tokens, `node:test` through `tsx`. Web only: no API change.

**Spec:** `docs/superpowers/specs/2026-12-25-home-sticky-notes-design.md` (read it first).

## Global Constraints

- The left side fills first, top to bottom, then the right. Three per side. Past six, the newest three are on the right and all older ones overlap on the left, oldest at the back.
- Only the dev Home, and only while its goals are on screen. Every other page, and Home while loading, failed or without goals, keeps today's dock.
- Nothing is stored outside the tab. Closing a note never changes what the agent is sent.
- A note that is running or waiting can't be closed, and no other note can be picked meanwhile.
- Copy, exactly: "Your questions" · "Clear notes" · "Close note" · "1 note" / "3 notes" · "Hide notes".
- Tints carry no meaning; states are in words. Tokens only, no hex, no dashed borders, light and dark.
- Barrel imports only; `goals-flow` must not import `agent`. A card's frame must never be re-parented or reordered.
- New web tests go by name into `test:regression` in `apps/web/package.json`.

## Review Focus

1. A conversation saved in the tab before this release has no `closed` list → Home opens and shows its notes (Task 2).
2. The picked note sits in the overlapping pile → it is in front and wholly readable (Task 1).
3. The window is resized across 1200px while a half-filled card is in the middle → the form keeps its text (Task 4).
4. A run fails or asks for a yes while the person is on another page → back on Home its note is picked and shows it (Task 4).
5. Twenty notes on a short window → none is off the screen, each can be reached by keyboard (Tasks 1, 4).

## Files

| File | Job |
|---|---|
| `apps/web/src/features/agent/notes-layout.js` (new) | Where each note stands, and the room left for the middle. Pure |
| `apps/web/src/features/agent/note.jsx` (new) | One note |
| `apps/web/src/features/agent/agent-notes.jsx` (new) | All notes: picking, closing, measuring, the strip |
| `apps/web/src/features/agent/conversation.js`, `agent-store.js` | Closed notes |
| `apps/web/src/lib/arrangement.js`, `components/ui/use-arrangement.js` | Who draws notes, and whether the page has room for them |
| `apps/web/src/features/goals-flow/{arrange-layout,arranged-home,goals-map-home}` | The middle, laid out in the room left |
| `apps/web/src/components/shell/{agent-place,agent-presence,agent-pieces}`, `features/agent/agent-dock.jsx` | The dock beside notes |

---

### Task 1: Where the notes stand

**Files:** Create `features/agent/notes-layout.js`, `features/agent/notes-layout.test.js`; modify `package.json` (paths under `apps/web/src`, and `apps/web/package.json`).

**Produces:**
- `NOTE_W = 232`, `NOTE_H = 148`, `SIDE = 272` (24 margin, the note, 16 gap), `PER_SIDE = 3`, `SIDES_FROM = 1200`
- `notesLayout({ ids, heights, picked, width, height, min }) → { mode, rects, room }`: `ids` oldest first; `heights` measured by id (`NOTE_H` until known); `min` the width the middle needs. `mode` is `"none" | "sides" | "strip"`, `rects[id] = { x, y, w, z }`, `room = { left, right }`

- [ ] **Step 1: Failing tests**

```js
const ids = (n) => Array.from({ length: n }, (_, i) => `n${i + 1}`);
const at = (n, o = {}) => notesLayout({ ids: ids(n), heights: {}, picked: null, width: 1440, height: 828, min: 640, ...o });
const side = (l, n) => ids(n).map((id) => (l.rects[id].x === 24 ? "L" : "R")).join("");

test("the left side fills before the right", () => {
  assert.equal(at(0).mode, "none");
  assert.deepEqual([1, 3, 4, 6].map((n) => side(at(n), n)), ["L", "LLL", "LLLR", "LLLRRR"]);
  const l = at(6);
  assert.ok(l.rects.n1.y < l.rects.n2.y && l.rects.n4.y === l.rects.n1.y);
});
test("past six the newest three stay right and the rest pile up left, oldest at the back", () => {
  const l = at(8);
  assert.equal(side(l, 8), "LLLLLRRR");
  assert.ok(l.rects.n1.z < l.rects.n5.z);
});
test("the middle gets what is left, and the right side is only taken when used", () => {
  assert.deepEqual([0, 3, 4].map((n) => at(n).room), [{ left: 0, right: 0 }, { left: 272, right: 0 }, { left: 272, right: 272 }]);
});
test("a side is used only if the middle keeps the width it needs", () => {
  assert.equal(side(at(5, { min: 1100 }), 5), "LLLLL");
  assert.equal(side(at(5, { min: 1100, width: 1700 }), 5), "LLLRR");
  assert.equal(at(5, { min: 1100, width: 1300 }).mode, "strip");
  assert.equal(at(5, { width: 1199 }).mode, "strip");
});
test("every note stays on the page and the picked one is in front, whole", () => {
  for (const n of [1, 6, 7, 20]) for (const height of [420, 828]) {
    const l = at(n, { height, picked: "n1", heights: { n1: Math.round(height * 0.4) } });
    for (const id of ids(n)) {
      const h = id === "n1" ? Math.round(height * 0.4) : NOTE_H;
      assert.ok(l.rects[id].y >= 0 && l.rects[id].y + h <= height, `${id} of ${n} at ${height}`);
      if (id !== "n1") assert.ok(l.rects.n1.z > l.rects[id].z);
    }
  }
});
```

- [ ] **Step 2: Run** `npx tsx --test src/features/agent/notes-layout.test.js` in `apps/web` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Notes in a side stand 16 apart from a top margin of 24. When their heights don't fit, tops are spread evenly between the top margin and the last top that fits, then each is clamped to the page.
- [ ] **Step 4: Run again** — Expected: PASS.
- [ ] **Step 5: Commit** "Work out where sticky notes stand"

### Task 2: Notes can be closed

**Files:** Modify `features/agent/conversation.js`, `agent-store.js`; test `features/agent/agent.test.js`.

**Produces:**
- `closeNote(c, id)` and `openNotes(c)` in `conversation.js`; `c.closed` is a list of turn ids, absent in older saved conversations
- `closeTurnNote(id)` in `agent-store.js`: applies it and saves

- [ ] **Step 1: Failing test**

```js
test("closing a note takes it off the page and changes nothing the agent is sent", () => {
  let c = startTurn(emptyConversation("t"), { id: "a", text: "One" });
  c = applyEvent(c, { type: "RUN_FINISHED" });
  const ask = (x) => runInput(x, { runId: "r", hub: "dev", timeZone: "UTC" });
  const closed = closeNote(c, "a");
  assert.deepEqual(openNotes(closed), []);
  assert.deepEqual(ask(closed), ask(c));
  const next = startTurn(closed, { id: "b", text: "Two" });
  assert.deepEqual(openNotes(next).map((t) => t.id), ["b"]);
  assert.deepEqual(openNotes(closeNote(next, "b")).map((t) => t.id), ["b"], "still running");
  const { closed: _gone, ...old } = c;
  assert.deepEqual(openNotes(old).map((t) => t.id), ["a"], "saved before notes could be closed");
});
```

- [ ] **Step 2: Run** `npx tsx --test src/features/agent/agent.test.js` — Expected: FAIL, `closeNote` is not a function.
- [ ] **Step 3: Implement** both. A turn that is `running` or `waiting` is never closed.
- [ ] **Step 4: Run again** — Expected: PASS.
- [ ] **Step 5: Commit** "Let a note be closed without forgetting it"

### Task 3: Home's middle fits the room that is left

**Files:** Modify `features/goals-flow/arrange-layout.js`, `arranged-home.jsx`, `goals-map-home.jsx`; test `arrange-layout.test.js`.

**Consumes:** a room `{ left, right, top }` (`top` is the strip's height). **Produces:** `layoutArrangement({ …, room = { left: 0, right: 0 } })`; `SIDE_BY_SIDE = 860`; `ArrangedHome` and `GoalsMap` take their size and centre from the stage less the room, held in `GoalsMap` state (`{ left: 0, right: 0, top: 0 }` until Task 4 sets it).

- [ ] **Step 1: Failing tests**, using that file's `run` helper

```js
test("the middle stays clear of the notes, and is one column only by the window's width", () => {
  const room = { left: 272, right: 272 };
  const l = run({ width: 1440, focus: ["a"], pieces: [{ key: "p", goalId: "a" }], room });
  assert.equal(l.mode, "columns");
  for (const r of Object.values(l.rects)) assert.ok(r.x >= 272 && r.x + r.w <= 1440 - 272);
});
test("a goal stands above its piece where they are too narrow side by side", () => {
  const l = run({ width: 1200, focus: ["a"], pieces: [{ key: "p", goalId: "a" }], room: { left: 272, right: 272 } });
  assert.equal(l.rects.p.x, l.rects["g:a"].x);
  assert.ok(l.rects.p.y >= l.rects["g:a"].y + l.rects["g:a"].h);
  assert.deepEqual(l.links, []);
});
```

- [ ] **Step 2: Run** that file — Expected: both FAIL.
- [ ] **Step 3: Implement.** `list` still tests the full `width`; everything horizontal uses the room. In `goals-map-home.jsx` the map, its toolbar, scroller, caption and centre move into the room, and `top` pushes everything down. With notes on the page the caption's second line is "One tile per objective."
- [ ] **Step 4: Run** `npm run test:regression` — Expected: PASS, with the old layout tests unchanged.
- [ ] **Step 5: Commit** "Lay Home's middle out in the room it is given"

### Task 4: The notes

**Files:** Create `features/agent/note.jsx`, `agent-notes.jsx`; modify `features/agent/{index,agent-dock,exchange}.jsx|js`, `lib/arrangement.js`, `components/ui/{use-arrangement,index}.js`, `components/shell/agent-pieces.jsx`, `goals-map-home.jsx`; test `lib/arrangement.test.js`, `agent.test.js`.

**Consumes:** `notesLayout`, `openNotes`, `closeTurnNote`, `replayTurn`, `shownExchange`, Home's room state.

**Produces:**
- `lib/arrangement.js`: `setNotesRenderer` / `getNotesRenderer`, and `setHasNotes` / `getHasNotes` / `subscribeHasNotes`; hooks `useOffersNotes(on)`, `useHasNotes()`. The shell sets the renderer beside `setPieceRenderer`
- `<AgentNotes stage min onRoom />`, exported from the agent's barrel
- `pickTurn(turn)` in `agent-store.js`: the body of the dock's `pick` (exchange, arrangement, the dropped-move notice), used by both the history list and the notes
- `canPick(turns)` in `conversation.js`: false while the latest is `running` or `waiting`

- [ ] **Step 1: Failing tests:** `canPick` over the five statuses; `setHasNotes` tells its listeners once per change; after leaving Home, `exchangeAfterLeaving` keeps a waiting turn, so `shownExchange` picks its note on return.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: `note.jsx`.** An `<li>` with the question (a button, `aria-pressed`), the reply, then `Asks` from `exchange.jsx` (exported) for choices, a yes or no, a failure and the working line. Not picked: the reply's first four lines and no links or buttons but the question and "Close note". Picked: the whole reply, up to 40vh, then it scrolls. Tint by the turn's place in the whole conversation, so closing one doesn't recolour the rest.
- [ ] **Step 4: `agent-notes.jsx`.** An `<ol aria-label="Your questions">` in the order asked. Each note is measured with a `ResizeObserver` and placed absolutely, sliding with the same transition as Home's goal cards; a new one gets `data-fly` and `flyParts`. Hover or focus inside a piled note lifts it. In a strip: the picked note at up to 30vh and the button that opens the list. One polite live region says a reply once it is done. Closing the picked note also puts the page back.
- [ ] **Step 5: Home** renders it inside `Stage`, outside anything keyed or re-mounted, with `min` 640 when arranged and 1100 when not, and calls `useOffersNotes` under the same condition as `useOffersArrangement`.
- [ ] **Step 6: Run** `npm run test:regression` — Expected: PASS.
- [ ] **Step 7: Commit** "Show each question and its reply as a sticky note"

### Task 5: The dock beside notes

**Files:** Modify `components/shell/{agent-place.js,agent-presence.jsx}`, `features/agent/agent-dock.jsx`, `app/globals.css`; test `agent-shell.test.js`.

**Consumes:** `useHasNotes()`, `openNotes`. **Produces:** `dockHas({ showing, notes })` → whether the dock stays open with the logo in it; `escapeStep({ open, showing, notes })` → `"restore" | "tuck" | "close" | null`; `barLabel(turn, notes)` → "Ask" with notes.

- [ ] **Step 1: Failing tests**

```js
test("with notes on Home the dock stays, and Esc tucks it once the page is back", () => {
  assert.equal(dockHas({ showing: false, notes: true }), true);
  assert.equal(escapeStep({ open: true, showing: true, notes: true }), "restore");
  assert.equal(escapeStep({ open: true, showing: false, notes: true }), "tuck");
  assert.equal(barLabel({ id: "t", status: "waiting" }, true), "Ask");
  assert.equal(barLabel({ id: "t", status: "waiting" }, false), "Needs your answer");
});
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** With notes: no exchange, no "Earlier", no scrim; "Clear notes" (`reset`) in the row; "Put it back" only while something is showing. The dock is at most 640px wide, so it stays clear of both sides at 1200px. A press on a note doesn't tuck the dock. Clearing brings the logo back to the centre.
- [ ] **Step 4: Run** `npm run test:regression` — Expected: PASS.
- [ ] **Step 5: Commit** "Keep only the input in the dock beside notes"

### Task 6: Tell people, and check it in a browser

**Files:** Modify `features/docs/content/developer-guide.md`, `CLAUDE.md` ("Agent-first home").

- [ ] **Step 1: Docs.** Notes on Home, how they stack, picking, closing, Clear notes, narrow windows; other pages as before.
- [ ] **Step 2: Everything,** in parallel: `npm run test:regression`, `npm run test:api`, `npm run test:shared`, `npm run typecheck:api`; then `npm run build:web` — Expected: PASS.
- [ ] **Step 3: In a browser,** on a local app with a test account and scripted replies, light and dark, at 1700, 1440, 1200, 1000 and 390 wide:

  | Do | See |
  |---|---|
  | Ask once | The note flies from the logo to the top left; its goal is in the middle |
  | Ask eight times with goals | Left fills, then right, then the pile on the left |
  | Ask something answered in words only | The map, whole, beside the notes |
  | Pick the oldest in the pile | It comes to the front in full; its cards return |
  | Half-fill a check-in, ask again, then resize | The text is still there |
  | Ask for a change | Yes and No on the note; no other note can be picked or closed |
  | Make a run fail | The reason and "Try again" on the note |
  | Suggest a date; Undo; again; Keep | As now, in the dock |
  | Close the picked note; Clear notes | The map returns; the logo goes back to the centre |
  | Put it back, then Esc | Plain map with the notes; then the dock tucks |
  | Leave Home during a run and come back | The note is there with its reply |
  | Reload | The notes are there, none picked |
  | Keyboard only | Every note, its close button and its answers can be reached |
  | Reduced motion on | Nothing flies or slides |
  | Plan, Evidence and the manager's home | As before |

- [ ] **Step 4: Commit** "Describe sticky notes in the guides"
