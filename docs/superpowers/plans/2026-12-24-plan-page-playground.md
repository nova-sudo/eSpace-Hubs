# The Plan page rearranges — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On Plan, the agent's answer folds the timeline around the actions it is about, instead of covering the page.

**Architecture:** `arrange_page` gains a list of action ids, checked on the server like today's plan actions. The one arrangement in `lib/arrangement.js` carries them. On Plan a pure function folds the rows `buildTimeline` already makes; every other page turns the ids into the plan action pieces it can already draw.

**Tech Stack:** Next.js 16 / React 19 (JSX), Tailwind v4 tokens, SWR, Express + zod, AG-UI over SSE, `node:test` through `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-24-plan-page-playground-design.md` (read it first). It builds on `2026-12-24-page-as-playground-design.md`, whose rules still hold.

## Global Constraints

- At most 8 `actions`, 2 goals in focus, 3 pieces, and one `move_to`.
- Nothing is saved without a click on **Keep**. No new endpoint, collection or stored data.
- Folding never changes the dates or their order. Today never folds. A fold with late actions says how many.
- A weekly trend or a card alone folds nothing. "Open in Plan" opens the plan unfolded.
- Copy, exactly: "Show" · "Hide" · "Save or cancel your changes first" · "Moved from Dec 23" · "Not saved yet" · "The move to Dec 30 wasn't saved." · "After the goal's due date" · "This goal has no actions in your plan."
- Days are the person's own, as `YYYY-MM-DD`; show them with `dayLabel` from `plan-timeline.js`.
- A card's iframe reloads, and loses what was typed, if its DOM node moves. Never re-parent or reorder card nodes.
- Design system v2: tokens only, no hex, no dashed borders, light and dark. Cross-feature imports through barrels only; `completion-plan` must not import `goals-flow` or `snapshots`.
- New web tests must be added by name to `test:regression` in `apps/web/package.json`.

## Review Focus

1. An answer from before this release, still in the tab's history, has no `actions` → picking it works (Task 2).
2. None of the named actions is on screen (deleted, or done with "Hide done" on) → nothing folds, never a page of folds only (Task 3).
3. The moved action was the only one on its old day → the day stays, holding the outline (Task 3).
4. The person ticks by keyboard while the page is folded and a move waits → the focus stays on a checkbox (Task 5).
5. The plan reloads (tab focus, a change elsewhere) while folded → folds the person opened stay open and the page doesn't jump (Task 4).

## Files

| File | Job |
|---|---|
| `apps/api/src/modules/agent/{arrange,app-tools,prompt}.ts` | The `actions` list: schema, check, explanation |
| `apps/web/src/lib/arrangement.js` | Carries `actions`; drops a move; says when Keep is off |
| `apps/web/src/components/ui/flown.jsx` (new) | "Flies out of the logo" wrapper, moved out of `agent-pieces.jsx` |
| `apps/web/src/lib/travel.js` (new) | Measure and slide cards, taken out of `goals-flow/use-travel.js` |
| `apps/web/src/features/completion-plan/plan-fold.js` (new) | Which actions are named, which rows fold, what a fold says. Pure |
| `apps/web/src/features/completion-plan/plan-timeline.js` | Rows, now with the outline a move leaves |
| `apps/web/src/features/completion-plan/plan-answer.jsx` (new) | Goals in focus and pieces, above the timeline |
| `apps/web/src/features/completion-plan/use-arranged-timeline.js` (new) | Scroll there and back; slide cards |
| `apps/web/src/features/completion-plan/{plan-timeline-view,completion-plan-page}.jsx` | Draw it, and say when the page can rearrange |
| `apps/web/src/components/shell/{agent-presence,agent-pieces}.jsx`, `features/agent/agent-dock.jsx` | The dock's lines and Keep; actions as pieces elsewhere |

---

### Task 1: `arrange_page` takes a list of actions

**Files:**
- Modify: `apps/api/src/modules/agent/arrange.ts`, `app-tools.ts`, `prompt.ts`
- Test: `apps/api/src/modules/agent/agent.test.ts`

**Interfaces:**
- Produces: `Arrangement` gains `actions: string[]` (max 8, default `[]`), streamed in the `arrange` activity next to `focus`, `pieces`, `keep_cards`.

- [ ] **Step 1: Write the failing tests**

```ts
test("named actions must be open ones in the active plan", () => {
  assert.equal(problem({ actions: ["a1"] }), null);
  assert.match(problem({ actions: ["a1", "nope"] })!, /no action.*nope/i);
  assert.match(problem({ actions: ["a2"] })!, /done/i);
  assert.match(problem({ actions: ["a1"] }, { ...FACTS, plan: null })!, /plan/i);
  assert.match(problem({ actions: ["a1"] }, { ...FACTS, plan: { ...FACTS.plan!, status: "draft" } })!, /draft/i);
  assert.equal(arrangeSchema.safeParse({ actions: Array(9).fill("a1") }).success, false);
});
```

  In "an accepted arrangement is streamed…" expect `actions: []` in the content too. In "the instructions put the page first…" add `assert.match(p, /On Plan, name the actions/);`.
- [ ] **Step 2: Run** `npx tsx --test src/modules/agent/agent.test.ts` from `apps/api` — Expected: FAIL on those three tests.
- [ ] **Step 3: Implement.** Take the plan, draft, unknown and done checks out of the piece loop into `actionProblem(id: string, facts: ArrangeFacts): string | null`, and use it for both. The empty check becomes "Name at least one goal in focus, one action, or one entry in pieces." Schema text: "Actions of the completion plan the answer is about, by id: the Plan page keeps these in view and folds the rest." Mention `actions` in the tool's description.
- [ ] **Step 4: Prompt.** Add under "Choosing what to show":

  > - On Plan, name the actions your answer is about in arrange_page, or put the goal in focus for all of its open ones. The page keeps them in view and folds the rest, so don't list them again in words. You only know the dates in the plan and what the user tells you: if a clash depends on another date, such as a release, ask for it.

- [ ] **Step 5: Run** the same tests and `npm run typecheck:api` from the root — Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "Let the agent name the plan actions an answer is about"`

### Task 2: The arrangement carries actions

**Files:**
- Modify: `apps/web/src/lib/arrangement.js`, `components/ui/use-arrangement.js`, `components/ui/index.js`, `components/shell/agent-pieces.jsx`, `features/goals-flow/arranged-home.jsx`
- Test: `apps/web/src/lib/arrangement.test.js`, `apps/web/src/features/agent/agent.test.js`

**Interfaces:**
- Produces, in `lib/arrangement.js`:
  - `EMPTY.actions: []`; `arrange()` sets it from `content.actions ?? []`, without repeats. `hasPieces` counts it.
  - `piecesElsewhere(state): Piece[]` — for pages other than Plan: `state.pieces` with named actions added as `{ key: "plan:<id>", kind: "plan_action", actionId }` before the cards, until there are 3. An action that already has a piece isn't added.
  - `dropMove(): void` — drops a waiting move and tells listeners; does nothing while it is saving. `subscribeDrop(listener: (move) => void): () => void`.
  - `setKeepBlocked(line: string | null)`, `getKeepBlocked()`, `subscribeKeepBlocked(listener)`.
- Produces, in `components/ui`: `useKeepBlocked(): string | null`, and `useBlocksKeep(line: string | null): void` (sets it while mounted, clears it on unmount).

- [ ] **Step 1: Write the failing tests** in `arrangement.test.js`

```js
test("named actions show, and become pieces where there is no timeline", () => {
  const s = arrange(EMPTY, { turnId: "t", content: arr({ actions: ["a1", "a2", "a2", "a3", "a4"], pieces: [move("a2")] }) });
  assert.deepEqual(s.actions, ["a1", "a2", "a3", "a4"]);
  assert.equal(isShowing(s), true);
  assert.deepEqual(piecesElsewhere(s).map((p) => p.key), ["plan:a2", "plan:a1", "plan:a3"]);
  const withCard = addCard(s, { turnId: "t", part: card("c1") });
  assert.deepEqual(piecesElsewhere(withCard).map((p) => p.key), ["plan:a2", "plan:a1", "card:c1"]);
  assert.match(describeShowing(s), /a1, a2, a3, a4/);
});

test("an arrangement from before actions existed still works", () => {
  assert.deepEqual(arrange(EMPTY, { turnId: "t", content: arr({ focus: ["g1"] }) }).actions, []);
});

test("a dropped move is told once, and never while it is being saved", () => {
  const told = [];
  const off = subscribeDrop((m) => told.push(m.to));
  clearArrangement();
  applyArrangement((s) => arrange(s, { turnId: "t", content: arr({ pieces: [move("a1", "2026-12-03")] }) }));
  setSuggestion({ status: "saving" }); dropMove();
  assert.equal(getArrangement().suggestion.status, "saving");
  setSuggestion({ status: "waiting" }); dropMove(); dropMove();
  assert.deepEqual([told, getArrangement().suggestion, getArrangement().pieces.length], [["2026-12-03"], null, 1]);
  off();
});
```

  In `agent.test.js`, beside the `replayTurn` test: a turn whose `arrange` part has `actions: ["a1"]` replays with `actions` equal to `["a1"]`, and one without the key replays with `[]`.
- [ ] **Step 2: Run** `npx tsx --test src/lib/arrangement.test.js src/features/agent/agent.test.js` from `apps/web` — Expected: FAIL (`piecesElsewhere`, `subscribeDrop` missing).
- [ ] **Step 3: Implement.** `PieceList` and `ArrangedHome` read `piecesElsewhere(arrangement)`, memoised on `arrangement`, in place of `arrangement.pieces`. `showingLine` in `agent-presence.jsx` adds a count of `actions` ("5 actions"), so a screen reader hears what came forward.
- [ ] **Step 4: Run** the same tests — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Carry the named plan actions in the page's arrangement"`

### Task 3: Fold the rows

**Files:**
- Create: `apps/web/src/features/completion-plan/plan-fold.js`, `plan-fold.test.js` (add to `test:regression`)
- Modify: `apps/web/src/features/completion-plan/plan-timeline.js`
- Test: also `plan-timeline.test.js`

**Interfaces:**
- Consumes: `arrangement.{focus, actions, pieces}` (Task 2), rows from `buildTimeline`.
- Produces:
  - `buildTimeline(goals, today, { hideDone, ghost })`, `ghost?: { id, title, due: string | null }`: the row for `due` exists and has `ghost: { id, title }`. It is not in `actions` and not counted in `late` or `done`. `spanLabel` is exported.
  - `namedActions(goals, arrangement): Set<string>` — `actions`, `plan_action` pieces, and every open action of the goals in focus. Not `weekly_trend` goals, and not a move on its own.
  - `foldRows(rows, named, opened: Set<string>, today): Entry[]`, where `Entry` is `{ kind: "row", key, row, kept: boolean }` or `{ kind: "fold", key, rowKeys: string[], open: boolean, count: number, line: string, late: number }`. An open fold is followed by its rows with `kept: false`. A fold is open when any of its `rowKeys` is in `opened`.

- [ ] **Step 1: Write the failing tests** (`act`, `goal` and `TODAY = "2026-11-10"` as in `plan-timeline.test.js`)

```js
const G = [goal(act("d1", "2026-10-28", true), act("d2", "2026-11-02", true), act("late", "2026-11-08"), act("x", "2026-11-12"),
  act("y", "2026-11-13"), act("run", "2026-11-18"), act("none", null), act("last", "2026-12-31"))];
const fold = (named, { opened = [], goals = G, ...options } = {}) => foldRows(buildTimeline(goals, TODAY, options), new Set(named), new Set(opened), TODAY);
const say = (entries) => entries.map((e) => (e.kind === "fold" ? `~ ${e.line}` : e.key));

test("rows between the named ones fold, in order, and today stays", () => {
  assert.deepEqual(say(fold(["late", "run"])), ["~ 2 done · Oct 28 – Nov 2", "2026-11-08", "today", "~ 2 more actions · Nov 12 – 13", "2026-11-18", "~ 2 more actions · No date, Dec 31"]);
});
test("a fold says what is late in it", () => {
  assert.equal(say(fold(["run"]))[0], "~ 3 more actions, 1 late · Oct 28 – Nov 8");
});
test("nothing folds when nothing named is on screen", () => {
  for (const e of [fold([]), fold(["gone"]), fold(["d1"], { hideDone: true })]) assert.ok(e.every((x) => x.kind === "row"));
});
test("opening a fold shows its rows and leaves the others", () => {
  const e = fold(["late", "run"], { opened: ["2026-11-12"] });
  assert.deepEqual(say(e).slice(3, 7), ["~ 2 more actions · Nov 12 – 13", "2026-11-12", "2026-11-13", "2026-11-18"]);
  assert.deepEqual(e.filter((x) => x.kind === "fold").map((x) => x.open), [false, true, false]);
});
test("a run with no actions in it is left as it is", () => {
  assert.deepEqual(say(fold(["x"], { goals: [goal(act("x", "2026-11-12"))] })), ["today", "2026-11-12", "end"]);
});
test("the day a move left stays, with the outline", () => {
  const ghost = { id: "run", title: "Do run", due: "2026-11-13" };
  const goals = [goal(act("run", "2026-11-18"))];
  const e = fold(["run"], { goals, ghost });
  assert.deepEqual(say(e), ["today", "2026-11-13", "2026-11-18", "end"]);
  assert.deepEqual([e[1].row.ghost.id, e[1].row.actions.length, e[1].row.done], ["run", 0, false]);
});
test("a goal in focus names its open actions; a trend and a waiting move name none", () => {
  const goals = [{ ...G[0], goalId: "g1" }];
  assert.deepEqual([...namedActions(goals, { focus: ["g1"], actions: [], pieces: [] })], ["late", "x", "y", "run", "none", "last"]);
  assert.equal(namedActions(goals, { focus: [], actions: [], pieces: [{ kind: "weekly_trend", goalId: "g1" }], suggestion: { actionId: "x" } }).size, 0);
});
```

  In `plan-timeline.test.js`: a ghost with `due: null` makes the `none` row; one on today or the last day lands on `today` / `end`; one older than two weeks makes `earlier`, whose note is that day.
- [ ] **Step 2: Run** both test files — Expected: FAIL (`plan-fold.js` missing).
- [ ] **Step 3: Implement.** In `buildTimeline`, put the ghost through the same sort and `rowOf` as an action, then lift it out of the row's `actions`. A row is kept when it is Today, has a named action, or has the ghost. Every other run with at least one action folds. The line is `N done` when all are done, else `N more action(s)`, then `, N late`; then ` · `, then "No date" and the span of its dates, joined by ", ".
- [ ] **Step 4: Run** both — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Work out which plan rows fold around an answer"`

### Task 4: The timeline folds on the page

**Files:**
- Create: `plan-answer.jsx`, `use-arranged-timeline.js`, `use-goal.js` in `features/completion-plan/`; `components/ui/flown.jsx`; `lib/travel.js`
- Modify: `plan-timeline-view.jsx`, `completion-plan-page.jsx`, `plan-action-piece.jsx`, `components/ui/index.js`, `components/shell/agent-pieces.jsx`, `features/goals-flow/use-travel.js`
- Test: `plan-fold.test.js`

**Interfaces:**
- Consumes: `namedActions`, `foldRows`, `ghost` (Task 3); `getPieceRenderer`, `hasPieces` (existing); `useOffersArrangement` (existing).
- Produces:
  - `Flown({ children, className })` in `components/ui`, moved unchanged from `agent-pieces.jsx`.
  - `lib/travel.js`: `measureCards(root, attr): Map<string, DOMRect>`, `travelCards(root, attr, from)`. `use-travel.js` uses them with `data-goal-row`; the plan uses `data-plan-action`.
  - `useGoal(goalId): { goal, ready }` from `useGoals`, replacing `useGoalDue` inside the piece.
  - `answerTarget({ move, focus, pieces, named, rows }): "move" | "answer" | actionId | null` in `plan-fold.js`: a waiting move first, then the block above the timeline when there is one, then the first named action in row order.
  - `useArrangedTimeline(root, { arranged, target, key })`.

- [ ] **Step 1: Write the failing test**

```js
test("the page goes to the move, else what stands above, else the first named action", () => {
  const rows = buildTimeline(G, TODAY);
  const named = new Set(["run", "x"]);
  const t = (over) => answerTarget({ move: null, focus: [], pieces: [], named, rows, ...over });
  assert.equal(t({ move: { actionId: "run" }, focus: ["g1"] }), "move");
  assert.equal(t({ focus: ["g1"] }), "answer");
  assert.equal(t({ pieces: [{ kind: "weekly_trend" }] }), "answer");
  assert.equal(t({ pieces: [{ kind: "plan_action", actionId: "run" }] }), "x");
  assert.equal(t({ named: new Set() }), null);
});
```

- [ ] **Step 2: Run** it — Expected: FAIL. Implement `answerTarget`; run — Expected: PASS.
- [ ] **Step 3: Extract** `Flown`, `lib/travel.js` and `useGoal` with no change in behaviour. Run `npm run test:regression` — Expected: PASS.
- [ ] **Step 4: `PlanAnswer({ goals, focus, pieces })`**, above the timeline's card, one column at full width.
  - One line per goal in focus: the title, linking to `/goals/<id>` through `useHubLink`, and "2 actions left · 1 done". A goal with none in the plan: "This goal has no actions in your plan." An id that isn't one of the person's goals: "This goal is no longer there."
  - Then every piece except `plan_action`, through `getPieceRenderer()`, each in `Flown`, keyed by `piece.key`, in one container that is always there while the page is arranged.
- [ ] **Step 5: `PlanTimeline`** takes `arrangement`, and draws `foldRows(...)`.
  - A fold is one `<li>` on the rail with a `<button aria-expanded>` holding the line and "Show" or "Hide". At least 44px high. Late folds use the peach text token.
  - In a kept row, actions that aren't named are dimmed: muted text and no outline, still tickable. Never by opacity.
  - The ghost is a card-sized outline (`box-shadow` with `--line`) holding the title in muted text, `aria-hidden`; the moved card already says "Moved from".
  - The moved card also shows "After the goal's due date" when `move.to` is later than the goal's `dueDate`.
  - `opened` is state in `PlanTimeline`, emptied when the arrangement's `focus`, `actions` or `pieces` change, and not when `goals` reloads.
- [ ] **Step 6: `useArrangedTimeline`.** While not arranged, a scroll listener remembers `window.scrollY`; when the arrangement goes, scroll back to it. On a new `target` or `key`, scroll the target to the centre (the block above: to the top, clear of the header). To slide cards, measure them in a `subscribeArrangement` listener, which runs before React draws the change, then `travelCards` in a layout effect after the scroll. This replaces the `scrollIntoView` in `ActionCard`. Scroll only when a new answer or a new move arrives: not when a move ends (Undo, Keep, a tick) and not when `goals` reloads.
- [ ] **Step 7: The page.** `useOffersArrangement(view === "checklist" && !editing)`. Pass the action's saved date as the ghost while `move` waits. With only a carried move (`!hasPieces`), nothing folds but the ghost and the highlight show.
- [ ] **Step 8: Run** `npm run test:regression`, then `npm run build:web` from the root — Expected: PASS.
- [ ] **Step 9: Commit** `git commit -m "Fold the plan's timeline around the agent's answer"`

### Task 5: Moves, ticks and the editor

**Files:**
- Modify: `completion-plan-page.jsx`, `plan-timeline-view.jsx`, `components/shell/{agent-presence.jsx,agent-place.js}`, `features/agent/agent-dock.jsx`
- Test: `apps/web/src/components/shell/agent-shell.test.js`

**Interfaces:**
- Consumes: `dropMove`, `subscribeDrop`, `useBlocksKeep`, `useKeepBlocked` (Task 2); `revealPage`, `isShowing` (existing).
- Produces: `keepState(suggestion, blocked): { ready, saving, line } | null` in `agent-place.js`. `AgentDock`'s `suggestion.ready` is false while Keep is blocked.

- [ ] **Step 1: Write the failing test** in `agent-shell.test.js`

```js
test("Keep waits for the plan to be read, and for unsaved edits to be settled", () => {
  const move = { actionId: "a1", to: "2026-12-30", from: "2026-12-23", status: "waiting" };
  assert.equal(keepState(null, "x"), null);
  assert.deepEqual(keepState(move, null), { ready: true, saving: false, line: null });
  assert.equal(keepState({ ...move, from: undefined }, null).ready, false);
  assert.deepEqual(keepState(move, "Save or cancel your changes first"), { ready: false, saving: false, line: "Save or cancel your changes first" });
  assert.equal(keepState({ ...move, status: "saving" }, null).saving, true);
});
```

- [ ] **Step 2: Run** `npx tsx --test src/components/shell/agent-shell.test.js` — Expected: FAIL. Implement `keepState`; run — Expected: PASS.
- [ ] **Step 3: The shell.** Use `keepState` for the dock's `suggestion`, and show its line when there is no other. `keep()` also returns early when `getKeepBlocked()` is set. On `subscribeDrop`: note it to the agent, then `setLine(droppedLine(to))` if something is still showing, else a toast.
- [ ] **Step 4: The page.**
  - `useBlocksKeep(held ? "Save or cancel your changes first" : null)`.
  - Ticking the action whose move waits calls `dropMove()` before the tick, and sets `focusNext` to that action's checkbox, since its card goes back to the old day and is drawn anew. With "Hide done" on, today's rule stays: the focus goes to the next action.
  - "Change plan" calls `revealPage()` first when `isShowing(getArrangement())`, then opens the editor.
- [ ] **Step 5: Run** `npm run test:regression` — Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "Keep a waiting move honest while the plan is ticked or edited"`

### Task 6: Tell people, and check it in a browser

**Files:**
- Modify: `apps/web/src/features/docs/content/developer-guide.md`, `CLAUDE.md`, `docs/superpowers/specs/2026-12-24-page-as-playground-design.md` (its Order: Plan first, link this design), `apps/web/src/features/goals-flow/goal-copy.js` (the comment for `weightLine` sits above `dueLine`; put it back)

- [ ] **Step 1: Docs.** In the guide, "On other pages it covers the page" becomes: on Plan the timeline folds around the actions the answer is about, and **Show** opens a fold; other pages are still covered. Update the "Agent-first home" row and the `completion-plan/` and `lib/` lines in `CLAUDE.md`.
- [ ] **Step 2: Everything** from the root, in parallel: `npm run test:regression`, `npm run test:api`, `npm run test:shared`; then `npm run typecheck:api` and `npm run build:web` — Expected: PASS.
- [ ] **Step 3: In a browser**, on a local app with a test account and scripted AI replies, a plan of at least 14 actions (late, today, undated, done, last day), light and dark, at 1440, 1000 and 390 wide:

  | Do | See |
  |---|---|
  | "What's left for my CI goal?" | Its actions in view, the rest folded, the goal's line above |
  | "What should I do this week?" (5 actions) | All five in view |
  | Open a fold, then focus the tab again | It stays open and the page doesn't jump |
  | Move an action; Undo; ask again; Keep | It slides, the outline stays until then, the page stays folded |
  | Tick that action with the keyboard while its move waits | The move is dropped, the dock says so, focus stays on the checkbox |
  | "When did my pass rate drop?" | The trend at full width above an unfolded timeline |
  | Open a check-in, type, ask about an action | The text is still in the form |
  | Change plan while folded with a move waiting | Editor open, toast: the move wasn't saved |
  | Type in the editor, then ask for a move | The layer, Keep off, "Save or cancel your changes first" |
  | Open in Plan from Home with a move | The whole plan, unfolded, the move highlighted with its outline |
  | Pick the week question from Earlier on Home | Three plan action pieces |
  | Scroll halfway, ask, Put it back; then Esc | The same scroll position; then the dock closes |
  | Reduced motion on | Nothing slides or flies |
  | Home and Evidence | As before |

- [ ] **Step 4: Commit** `git commit -m "Describe the folding plan in the guides"`
