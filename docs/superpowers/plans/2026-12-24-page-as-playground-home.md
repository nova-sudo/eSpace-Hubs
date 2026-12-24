# The page is the agent's playground: Home release — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the split chat page: on Home the agent rearranges the goals map and flies pieces out of its logo, and moving a plan action is previewed until the person presses Keep.

**Architecture:** A new app tool, `arrange_page`, is checked on the server and streamed as an `arrange` activity holding ids only. The browser keeps one arrangement in `lib/arrangement.js`; Home draws it over its own map, other pages in a full-width layer, and each piece reads the app's own data. The shell maps a piece's kind to its component, so no product surface imports another.

**Tech Stack:** Next.js 16 / React (JSX), Tailwind v4 tokens, SWR, Express + zod, AG-UI over SSE, `node:test` through `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-24-page-as-playground-design.md` (read it first). The mock in `docs/mocks/agent-playground/bring-it-here.html` shows the intent; the spec wins where they differ.

## Global Constraints

- At most 2 goals in focus and 3 pieces. Protected cards may push it past 3 (spec, Follow-ups).
- Nothing is saved without a click on **Keep**. `save_completion_plan` stays in `PERSON_ONLY`.
- The `arrange` activity carries ids and dates only. Numbers and titles on app pieces come from the app's own data.
- No new endpoint, collection or stored data.
- The dock's answer text takes at most 40% of the window's height; cards in the dock are not held to that.
- "Phone" = under 960px. The map becomes a list under `MAP_MIN_WIDTH` (1100).
- Copy, exactly: "Not saved yet" · "Undo" · "Keep" · "Put it back" · "Moved from Nov 26" · "After the goal's due date" · "The move to Dec 3 wasn't saved." · "Your plan changed since I looked. This action is now due Dec 1." · "12 more goals" · "Open in Plan" · "Open in Snapshots".
- Dates are the person's own day as `YYYY-MM-DD`; show them with `dayLabel` from `completion-plan/plan-timeline.js`.
- Design system v2: tokens only, no hex, no dashed borders, light and dark. Cross-feature imports through barrels only.
- `/manager` (`AgentHome`) keeps its conversation page and its cards.
- A shown card's iframe reloads, and loses what was typed, if its DOM node moves. Never re-parent or reorder card nodes; move them with CSS.
- New web tests must be added to `test:regression` in `apps/web/package.json`, which lists files by name.

## Review Focus

1. The agent's run fails or is stopped after the page has rearranged → the arrangement stays, the error shows in the dock, and Put it back works (Task 3).
2. The action is ticked done in the same tab while its move waits → Keep saves nothing and says the plan changed (Task 4).
3. The plan action has no date yet → it shows "Had no date" instead of "Moved from …", and Keep still works (Task 4).
4. A focused goal is outside the objective filter that was on → it still shows, and the filter is back after Put it back (Task 6).
5. The person goes to another page while the agent is still working → what it then shows appears on the new page with the dock open, never with no way to close it (Tasks 3 and 7).

## Files

| File | Job |
|---|---|
| `apps/api/src/modules/agent/arrange.ts` (new) | Schema and checks of `arrange_page`. Pure |
| `apps/api/src/modules/agent/{app-tools,events,run,routes,prompt}.ts` | Offer, stream, check, wire and explain the tool |
| `apps/web/src/lib/arrangement.js` (new) | The arrangement: rules (pure) and the one store |
| `apps/web/src/components/ui/use-arrangement.js` (new) | React hooks over that store |
| `apps/web/src/features/agent/{agent-store,conversation,presence-flags}.js` | Feed the arrangement; which exchange the dock shows |
| `apps/web/src/features/agent/{exchange,history-list,card-piece}.jsx` (new) | The dock's one exchange, earlier questions, a card as a piece |
| `apps/web/src/features/completion-plan/{move-action.js,plan-action-piece.jsx}` (new) | Rules and saving of a move; the piece |
| `apps/web/src/features/snapshots/{trend-points.js,weekly-trend-piece.jsx}` (new) | The trend's points; the piece |
| `apps/web/src/features/goals-flow/{arrange-layout.js,focus-card.jsx,arranged-home.jsx}` (new) | Home's rearranged layout |
| `apps/web/src/components/shell/{agent-pieces.jsx,agent-layer.jsx}` (new), `agent-presence.jsx`, `agent-place.js` | Kind → component, the layer, dock behaviour |

---

### Task 1: The `arrange_page` tool

**Files:**
- Create: `apps/api/src/modules/agent/arrange.ts`
- Modify: `apps/api/src/modules/agent/app-tools.ts`, `events.ts`, `run.ts`, `routes.ts`
- Test: `apps/api/src/modules/agent/agent.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // arrange.ts
  export const arrangeSchema; // { focus: string[] (max 2, default []), pieces: Piece[] (max 3, default []), keep_cards: boolean (default false) }
  export type Arrangement = z.infer<typeof arrangeSchema>;
  // Piece: { kind: "plan_action", action_id, move_to?: "YYYY-MM-DD" } | { kind: "weekly_trend", goal_id, mark_week?: "W45-2026" }
  export interface ArrangeFacts {
    goalIds: ReadonlySet<string>;
    plan: { status: "draft" | "active"; actions: ReadonlyMap<string, { done: boolean }> } | null;
    /** goal id → saved weeks holding a number for it */
    weeks: ReadonlyMap<string, ReadonlySet<string>>;
  }
  export function checkArrangement(a: Arrangement, f: ArrangeFacts, today: string): string | null; // the problem, for the model
  export function arrangeFacts(tree: GoalTreeView, guided: GuidedView, snapshots: SnapshotView[]): ArrangeFacts;
  export function dayIn(now: Date, timeZone?: string): string; // YYYY-MM-DD, UTC for a bad zone
  // app-tools.ts: AppTool gains  check?: "arrange"
  // run.ts: RunDeps gains  checkArrangement(a: Arrangement): Promise<string | null>
  // events.ts: ActivityType gains "arrange"
  ```
- The browser receives `ACTIVITY_SNAPSHOT { activityType: "arrange", content: { focus, pieces, keep_cards } }`.

- [ ] **Step 1: Write the failing tests** (add `checkArrangement: async () => null` to the harness's deps, overridable per test)

```ts
const FACTS: ArrangeFacts = {
  goalIds: new Set(["g1", "g2"]),
  plan: { status: "active", actions: new Map([["a1", { done: false }], ["a2", { done: true }]]) },
  weeks: new Map([["g1", new Set(["W45-2026"])]]),
};
const problem = (a: object, facts = FACTS) => checkArrangement(arrangeSchema.parse(a), facts, "2026-11-24");

test("an arrangement names only what is there", () => {
  assert.equal(problem({ focus: ["g1"], pieces: [{ kind: "plan_action", action_id: "a1", move_to: "2026-12-03" }] }), null);
  assert.equal(problem({ pieces: [{ kind: "weekly_trend", goal_id: "g1", mark_week: "W45-2026" }] }), null);
  assert.match(problem({ focus: ["nope"] })!, /goal/i);
  assert.match(problem({ pieces: [{ kind: "plan_action", action_id: "nope" }] })!, /action/i);
  assert.match(problem({ pieces: [{ kind: "weekly_trend", goal_id: "g1", mark_week: "W12-2026" }] })!, /week/i);
  assert.match(problem({})!, /focus|pieces/);
});

test("a move needs an active plan, an open action and a day from today on", () => {
  const move = (action_id: string, move_to: string) => ({ pieces: [{ kind: "plan_action", action_id, move_to }] });
  assert.equal(problem(move("a1", "2026-11-24")), null);
  assert.match(problem(move("a1", "2026-11-23"))!, /today/i);
  assert.match(problem(move("a2", "2026-12-03"))!, /done/i);
  assert.match(problem(move("a1", "2026-12-03"), { ...FACTS, plan: { ...FACTS.plan!, status: "draft" } })!, /draft/i);
  assert.match(problem(move("a1", "2026-12-03"), { ...FACTS, plan: null })!, /plan/i);
  assert.equal(arrangeSchema.safeParse(move("a1", "2026-02-31")).success, false);
  const two = { pieces: [move("a1", "2026-12-03").pieces[0], move("a1", "2026-12-04").pieces[0]] };
  assert.match(problem(two)!, /one/i);
});

test("a refused arrangement moves nothing and goes back to the model", async () => {
  // harness with checkArrangement: async () => "There is no such goal."
  // model calls arrange_page { focus: ["x"] }, then answers in text
  // assert: no ACTIVITY_SNAPSHOT; the TOOL_CALL_RESULT content includes "There is no such goal."
});

test("an accepted arrangement is streamed with its ids and never writes", async () => {
  // assert: one ACTIVITY_SNAPSHOT, activityType "arrange", content deepEquals
  // { focus: ["g1"], pieces: [], keep_cards: false }; toolBox calls is []
});

test("only the dev hub can be arranged", () => {
  assert.ok(appTools("dev").some((t) => t.name === "arrange_page"));
  assert.ok(!appTools("manager").some((t) => t.name === "arrange_page"));
});
```

- [ ] **Step 2: Run** `cd apps/api && npx tsx --test src/modules/agent/agent.test.ts` — Expected: FAIL, `arrange.js` not found.
- [ ] **Step 3: Implement `arrange.ts`.** Reuse the day check from `completion-plan/schemas.ts` by exporting its `day` schema. `arrangeFacts` uses `allGoals` and `livePlan` from `completion-plan/plan.ts`; a week counts when `goalReadings[goalId].cumulative` is a finite number. A plan action is refused, with or without `move_to`, when the plan isn't active, the action isn't in it, or it is already done.
- [ ] **Step 4: Wire it.** `runAppTool` in `run.ts` becomes async and, for `check === "arrange"`, returns `answer(call, "Not shown. " + problem, true)` before emitting. In `routes.ts` load `goalTree`, `guided` and `listSnapshots(principal, 200)` only when the tool is called, and pass `dayIn(new Date(), input.forwardedProps.timeZone)`. A failed load answers "This didn't work. Try again, or tell the user it is unavailable." as an error. Tool description:

  > Rearrange the page around the user's own goals: bring up to 2 goals forward and up to 3 pieces beside them. plan_action shows one action of their completion plan (ids from open_process, process plan); add move_to to suggest another date, which the user keeps or undoes. weekly_trend shows a goal's saved weeks; mark_week points at one. Each call describes everything that should be on the page; what you leave out goes away. Set keep_cards when a card from an earlier answer should stay.

- [ ] **Step 5: Run** the same test, then `npm run typecheck:api` from the root — Expected: PASS, no type errors.
- [ ] **Step 6: Commit** `git commit -m "Let the agent rearrange the page, checked on the server"`

---

### Task 2: The arrangement's rules and store

**Files:**
- Create: `apps/web/src/lib/arrangement.js`, `apps/web/src/lib/arrangement.test.js`, `apps/web/src/components/ui/use-arrangement.js`
- Modify: `apps/web/src/components/ui/index.js`, `apps/web/package.json`

**Interfaces:**
- Produces:
  ```js
  // state: { focus: string[], pieces: Piece[], suggestion: Suggestion|null, notice: string|null, used: string[] }
  // Piece: { key, kind: "plan_action", actionId } | { key, kind: "weekly_trend", goalId, markWeek } | { key, kind: "card", turnId, part }
  //   keys: `plan:${actionId}`, `trend:${goalId}`, `card:${part.id}`
  // Suggestion: { actionId, to, from: undefined|null|"YYYY-MM-DD", status: "waiting"|"saving"|"failed" }
  //   from: undefined until the piece has read the plan; null = the action had no date
  export const EMPTY;
  export function arrange(state, { turnId, content });      // content is the "arrange" activity's
  export function addCard(state, { turnId, part });
  export const isShowing = (state) => boolean;              // focus, pieces or a suggestion
  export function describeShowing(state);                   // string for the agent, or null
  // the store
  export const getArrangement, subscribeArrangement;
  export function applyArrangement(change);                 // change: (state) => state
  export function markUsed(key); setMovedFrom(day); setSuggestion(patchOrNull); clearArrangement(); clearNotice();
  export function carrySuggestion(); arriveOnPage();        // arriveOnPage(): keeps only a carried suggestion; returns the dropped one or null
  export function setPieceRenderer(Component), getPieceRenderer();
  export function setCanRearrange(on); getCanRearrange;     // Home says it can
  // use-arrangement.js
  export const useArrangement = () => state; useCanRearrange(); useOffersArrangement(on); // the last sets the flag while mounted
  ```
- `lib/arrangement.js` imports no feature. The `notice` after a dropped suggestion stores the day (`{ dropped: "2026-12-03" }`); the dock words it.

- [ ] **Step 1: Write the failing tests**

```js
const arr = (over) => ({ focus: [], pieces: [], keep_cards: false, ...over });
const move = (id, to) => ({ kind: "plan_action", action_id: id, move_to: to });
const card = (id) => ({ id, kind: "view", content: {} });
const keys = (s) => s.pieces.map((p) => p.key);

test("an arrangement replaces goals and app pieces, and earlier cards unless kept", () => {
  let s = addCard(arrange(EMPTY, { turnId: "t1", content: arr({ focus: ["g1"] }) }), { turnId: "t1", part: card("c1") });
  assert.deepEqual(keys(s), ["card:c1"]);
  const next = arr({ focus: ["g2"], pieces: [{ kind: "weekly_trend", goal_id: "g2" }] });
  assert.deepEqual(keys(arrange(s, { turnId: "t2", content: next })), ["trend:g2"]);
  assert.deepEqual(keys(arrange(s, { turnId: "t2", content: { ...next, keep_cards: true } })), ["trend:g2", "card:c1"]);
  assert.deepEqual(arrange(s, { turnId: "t2", content: next }).focus, ["g2"]);
});

test("a card of the same answer stays, whichever came first", () => {
  const s = addCard(EMPTY, { turnId: "t1", part: card("c1") });
  assert.deepEqual(keys(arrange(s, { turnId: "t1", content: arr({ pieces: [move("a1")] }) })), ["plan:a1", "card:c1"]);
});

test("a fourth piece sends the oldest away, but not a used card or a waiting move", () => {
  const add = (s, id) => addCard(s, { turnId: id, part: card(id) });
  let s = ["c1", "c2", "c3", "c4"].reduce(add, EMPTY);
  assert.deepEqual(keys(s), ["card:c2", "card:c3", "card:c4"]);
  s = add({ ...s, used: ["card:c2"] }, "c5");
  assert.deepEqual(keys(s), ["card:c2", "card:c4", "card:c5"]);
  const m = arrange(EMPTY, { turnId: "t", content: arr({ pieces: [move("a1", "2026-12-03")] }) });
  assert.deepEqual(keys(["c1", "c2", "c3"].reduce(add, m)), ["plan:a1", "card:c2", "card:c3"]);
  const all = { ...["c1", "c2", "c3"].reduce(add, EMPTY), used: ["card:c1", "card:c2", "card:c3"] };
  assert.equal(add(all, "c4").pieces.length, 4);
});

test("a used card outlives a new arrangement", () => {
  const s = { ...addCard(EMPTY, { turnId: "t1", part: card("c1") }), used: ["card:c1"] };
  assert.deepEqual(keys(arrange(s, { turnId: "t2", content: arr({ focus: ["g1"] }) })), ["card:c1"]);
});

test("a move is replaced by another date, dropped by another arrangement, kept by a card", () => {
  const s = arrange(EMPTY, { turnId: "t1", content: arr({ pieces: [move("a1", "2026-12-03")] }) });
  assert.deepEqual(s.suggestion, { actionId: "a1", to: "2026-12-03", from: undefined, status: "waiting" });
  const again = arrange({ ...s, suggestion: { ...s.suggestion, from: "2026-11-26" } }, { turnId: "t2", content: arr({ pieces: [move("a1", "2026-12-10")] }) });
  assert.deepEqual([again.suggestion.to, again.suggestion.from, again.notice], ["2026-12-10", "2026-11-26", null]);
  const other = arrange(s, { turnId: "t2", content: arr({ focus: ["g1"] }) });
  assert.deepEqual([other.suggestion, other.notice], [null, { dropped: "2026-12-03" }]);
  assert.equal(addCard(s, { turnId: "t2", part: card("c1") }).suggestion.to, "2026-12-03");
});

test("only a carried move survives a change of page", () => {
  const start = () => { clearArrangement(); applyArrangement((s) => arrange(s, { turnId: "t", content: arr({ focus: ["g1"], pieces: [move("a1", "2026-12-03")] }) })); };
  start();
  assert.equal(arriveOnPage().to, "2026-12-03");
  assert.equal(isShowing(getArrangement()), false);
  start(); carrySuggestion();
  assert.equal(arriveOnPage(), null);
  assert.deepEqual([getArrangement().focus, getArrangement().pieces, getArrangement().suggestion.to], [[], [], "2026-12-03"]);
  assert.equal(arriveOnPage().to, "2026-12-03"); // carried once
});

test("the agent is told what is showing, and that a move isn't saved", () => {
  assert.equal(describeShowing(EMPTY), null);
  const s = arrange(EMPTY, { turnId: "t", content: arr({ focus: ["g1"], pieces: [move("a1", "2026-12-03")] }) });
  const text = describeShowing(s);
  for (const part of ["g1", "a1", "2026-12-03", "not saved"]) assert.ok(text.includes(part), part);
});
```

- [ ] **Step 2: Add the file to `test:regression`, run** `cd apps/web && npx tsx --test src/lib/arrangement.test.js` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Cards keep their relative order in `pieces` and always follow app pieces, so React never reorders an iframe. `setSuggestion(null)` is used after Keep and Undo. Clear everything on the window event `auth:user-storage-cleared`, as `agent-store.js` does.
- [ ] **Step 4: Run** the test — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Keep one arrangement of the page, with its rules"`

---

### Task 3: Feed the arrangement from the conversation

**Files:**
- Modify: `apps/web/src/features/agent/agent-store.js`, `conversation.js`, `presence-flags.js`, `index.js`
- Test: `apps/web/src/features/agent/agent.test.js`

**Interfaces:**
- Consumes: Task 2's `arrange`, `addCard`, `applyArrangement`, `describeShowing`, `getArrangement`, `clearNotice`.
- Produces:
  ```js
  // conversation.js
  export function arrangeFromEvent(state, turnId, event);   // state after an ACTIVITY_SNAPSHOT "arrange" | "mcp-apps" | "view"; else the same state
  export function replayTurn(turn);                         // a past turn's arrangement, without move_to
  export function runInput(c, { …, showing });              // adds { description: "What the page is showing now", value }
  // agent-store.js
  export function noteFromPage(text);                       // noteFromCard("page", text)
  // presence-flags.js  (beside pickStagedTurn / useStagedTurnId, which Task 7 deletes with their callers)
  export const showExchange = (turnId | null) => void; export const useShownExchangeId;
  export function exchangeAfterLeaving(turn);               // turn.id if running or waiting, else null
  ```
- `stageTurn` is deleted in Task 7 with its last caller.

- [ ] **Step 1: Write the failing tests**

```js
const shown = (activityType, content, id = "ui1") => ({ type: "ACTIVITY_SNAPSHOT", messageId: id, activityType, content });
const ARR = { focus: ["g1"], pieces: [{ kind: "plan_action", action_id: "a1", move_to: "2026-12-03" }], keep_cards: false };

test("what the agent shows lands on the page; choices, links and text don't", () => {
  const s = arrangeFromEvent(EMPTY, "u1", shown("arrange", ARR));
  assert.deepEqual([s.focus, s.suggestion.to], [["g1"], "2026-12-03"]);
  assert.equal(arrangeFromEvent(s, "u1", shown("view", { title: "x", blocks: [] }, "v1")).pieces.length, 2);
  for (const e of [shown("choices", {}), shown("page", {}), { type: "RUN_ERROR", message: "x" }, { type: "RUN_FINISHED" }])
    assert.equal(arrangeFromEvent(s, "u1", e), s);
});

test("an earlier answer comes back without offering its move again", () => {
  const turn = lastTurn(play(asked(), [shown("arrange", ARR), shown("view", { title: "x", blocks: [] }, "v1")]));
  const s = replayTurn(turn);
  assert.deepEqual([s.focus, s.pieces.map((p) => p.key), s.suggestion], [["g1"], ["plan:a1", "card:v1"], null]);
});

test("the next run says what is showing", () => {
  const input = runInput(asked(), { runId: "r", hub: "dev", showing: "In focus: g1" });
  assert.deepEqual(input.context.at(-1), { description: "What the page is showing now", value: "In focus: g1" });
  assert.deepEqual(runInput(asked(), { runId: "r", hub: "dev", showing: null }).context, []);
});

test("leaving a page keeps an answer that is still coming or waiting", () => {
  const t = (status) => ({ id: "u1", status });
  assert.deepEqual(["running", "waiting", "done", "error"].map((s) => exchangeAfterLeaving(t(s))), ["u1", "u1", null, null]);
});
```

- [ ] **Step 2: Run** `cd apps/web && npx tsx --test src/features/agent/agent.test.js` — Expected: FAIL, missing exports.
- [ ] **Step 3: Implement.** In `run()`, call `applyArrangement((s) => arrangeFromEvent(s, turnId, event))` for each event, except when the page is itself the conversation: read that through a new getter `conversationOnPage()` in `presence-flags.js`. `send()` calls `showExchange(newTurnId)` and `clearNotice()`, and passes `describeShowing(getArrangement())` as `showing`. `resetConversation()` clears the arrangement and the shown exchange. After a reload the shown exchange is null unless the restored turn is waiting.
- [ ] **Step 4: Run** the test — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Send what the agent shows to the page"`

---

### Task 4: Moving a plan action

**Files:**
- Create: `apps/web/src/features/completion-plan/move-action.js`, `move-action.test.js`, `plan-action-piece.jsx`
- Modify: `completion-plan-page.jsx`, `plan-timeline-view.jsx`, `use-completion-plan.js`, `index.js` (same folder), `apps/web/package.json`

**Interfaces:**
- Consumes: `useArrangement`, `setMovedFrom`, `carrySuggestion`; existing `savePlan`, `planPayload`, `dayLabel`, `PLAN_KEY`.
- Produces:
  ```js
  // move-action.js (pure, except keepMove's injected calls)
  export function applyMove(page, { actionId, from, to });  // { ok: true, goals, baseVersion } | { ok: false, reason: "gone"|"done"|"changed", due }
  export async function keepMove(move, { load, save });     // { status: "kept", saved } | { status: "changed", line } | { status: "failed", line }
  export function movedLine(from, today);                   // "Moved from Nov 26" | "Had no date"
  export function pieceDates(goals, { actionId, to });      // up to 3 [{ day, actions: [{ id, title, moving }] }], soonest first
  export function withMove(goals, suggestion);              // goals with the suggested date on that action
  // index.js
  export { PlanActionPiece, keepPlanMove };                 // keepPlanMove(move): keepMove with the real API, then updates the SWR cache
  // <PlanActionPiece actionId onGoal />       onGoal(goalId) once the plan is loaded
  ```

- [ ] **Step 1: Write the failing tests**

```js
const page = (over = {}) => ({ status: "active", version: "v2", goals: [{ goalId: "g1", title: "Restore", tier: "achieved", actions: [
  { id: "a1", title: "Write the runbook", due: "2026-11-26", done: false, ...over }, { id: "a2", title: "Run a drill", due: "2026-12-10", done: false }] }] });
const move = { actionId: "a1", from: "2026-11-26", to: "2026-12-03" };

test("a move changes one date and is based on the latest version", () => {
  const r = applyMove(page(), move);
  assert.equal(r.baseVersion, "v2");
  assert.deepEqual(r.goals[0].actions.map((a) => a.due), ["2026-12-03", "2026-12-10"]);
  assert.deepEqual(r.goals[0].actions.map((a) => a.id), ["a1", "a2"]);
});

test("a move stops when its action changed meanwhile", () => {
  assert.deepEqual(applyMove(page({ due: "2026-12-01" }), move), { ok: false, reason: "changed", due: "2026-12-01" });
  assert.equal(applyMove(page({ done: true }), move).reason, "done");
  assert.equal(applyMove({ ...page(), goals: [] }, move).reason, "gone");
  assert.equal(applyMove({ ...page(), status: "draft" }, move).ok, false);
});

test("an action with no date can be moved", () => {
  assert.equal(applyMove(page({ due: null }), { ...move, from: null }).ok, true);
  assert.equal(movedLine(null, "2026-11-24"), "Had no date");
  assert.equal(movedLine("2026-11-26", "2026-11-24"), "Moved from Nov 26");
});

test("Keep saves once, and never over a change", async () => {
  const load = async () => ({ ok: true, data: page() });
  let sent;
  const kept = await keepMove(move, { load, save: async (goals, v) => { sent = v; return { ok: true, data: { version: "v3" } }; } });
  assert.deepEqual([kept.status, sent], ["kept", "v2"]);
  const never = async () => assert.fail("must not save");
  const changed = await keepMove(move, { load: async () => ({ ok: true, data: page({ due: "2026-12-01" }) }), save: never });
  assert.deepEqual([changed.status, changed.line], ["changed", "Your plan changed since I looked. This action is now due Dec 1."]);
  const refused = await keepMove(move, { load, save: async () => ({ ok: false, error: { code: "plan_changed" } }) });
  assert.equal(refused.status, "changed");
  const down = await keepMove(move, { load, save: async () => ({ ok: false, error: { code: "network", message: "Offline" } }) });
  assert.equal(down.status, "failed");
  assert.equal((await keepMove(move, { load: async () => ({ ok: false, error: { message: "Offline" } }), save: never })).status, "failed");
});

test("the piece shows three dates: now, suggested and the nearest other", () => {
  const days = pieceDates(page().goals, { actionId: "a1", to: "2026-12-03" });
  assert.deepEqual(days.map((d) => d.day), ["2026-11-26", "2026-12-03", "2026-12-10"]);
  assert.deepEqual(days.map((d) => d.actions.some((a) => a.moving)), [false, true, false]);
  assert.equal(pieceDates(page().goals, { actionId: "a1" })[0].actions[0].moving, false);
});

test("the plan page shows a carried move at its new date", () => {
  assert.equal(withMove(page().goals, move)[0].actions[0].due, "2026-12-03");
  assert.equal(withMove(page().goals, null)[0].actions[0].due, "2026-11-26");
});
```

- [ ] **Step 2: Add the file to `test:regression`, run it** — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `move-action.js`.** Lines for the other cases: done → "This action is already done, so I left it."; gone, or a plan that isn't active → "This action isn't in your plan any more."; now undated → "Your plan changed since I looked. This action has no date now."; failed → "It wasn't saved. Try again." On `plan_changed`, load once more to word the line; do not save again.
- [ ] **Step 4: Run** the test — Expected: PASS.
- [ ] **Step 5: Build `PlanActionPiece`** on `useCompletionPlan()`, following the week columns in the mock. It calls `setMovedFrom(due)` once, when a suggestion for its action has `from === undefined`. Badges: "From your plan"; `movedLine`; "After the goal's due date" when `to` is later than the goal's `dueDate` from `useGoals()`. "Open in Plan" is a `Link` to `/plan` through `useHubLink` whose `onClick` calls `carrySuggestion()`. States: loading (`Loader`), load error (message and "Try again"), and action missing ("This action isn't in your plan any more.").
- [ ] **Step 6: Show a carried move on the Plan page.** `CompletionPlanPage` passes `withMove(ticks.goals, suggestion)` to `PlanTimeline` with a new prop `movedId`; that action gets the sky ring and `movedLine`, and scrolls into view once. The page also calls `setMovedFrom` if `from` is still undefined.
- [ ] **Step 7: Run** `npm run test:regression` and `npm run build:web` from the root — Expected: PASS.
- [ ] **Step 8: Commit** `git commit -m "Preview and keep a move in the completion plan"`

---

### Task 5: The weekly trend

**Files:**
- Create: `apps/web/src/features/snapshots/trend-points.js`, `trend-points.test.js`, `weekly-trend-piece.jsx`
- Modify: `compare-weeks.js`, `index.js` (same folder), `apps/web/package.json`

**Interfaces:**
- Produces:
  ```js
  // compare-weeks.js: lifted out of goalChange, which now calls it
  export function restartsBetween(a, b, spec);   // two readSide() results → "month" | "quarter" | "year" | null
  // trend-points.js
  export function trendPoints({ snapshots, goalId, spec, markWeek }); // snapshots newest first, as the store keeps them
  // → { points: [{ week, x, value, text, marked, joins, restart }], readings: number, target: {op,value}|null }
  //   x: calendar weeks since the first point; joins: draw a line from the previous point
  // index.js: export { WeeklyTrendPiece }        // <WeeklyTrendPiece goalId markWeek />
  ```

- [ ] **Step 1: Write the failing tests** (`snap(week, value, over)` builds a snapshot with `goalReadings.g`; the spec is `{ widget: "FIRST_PASS_RATE" }`)

```js
test("the last eight saved weeks, or the eight around a marked older one", () => {
  const weeks = Array.from({ length: 20 }, (_, i) => snap(`W${45 - i}-2026`, 80)); // W45 … W26
  assert.deepEqual(ends(trendPoints({ snapshots: weeks, goalId: "g", spec })), ["W38-2026", "W45-2026"]);
  const old = trendPoints({ snapshots: weeks, goalId: "g", spec, markWeek: "W30-2026" });
  assert.equal(old.points.length, 8);
  assert.equal(old.points.find((p) => p.marked).week, "W30-2026");
  assert.deepEqual(ends(trendPoints({ snapshots: weeks, goalId: "g", spec, markWeek: "W40-2026" })), ["W38-2026", "W45-2026"]);
});

test("a week without a number or never saved is a gap, never zero", () => {
  const { points } = trendPoints({ snapshots: [snap("W45-2026", 81), snap("W44-2026", null), snap("W43-2026", 88), snap("W41-2026", 86)], goalId: "g", spec });
  assert.deepEqual(points.map((p) => [p.x, p.value, p.joins]), [[0, 86, false], [2, 88, false], [3, null, false], [4, 81, false]]);
});

test("a running total that starts over breaks the line", () => {
  const q = (week, value, w) => snap(week, value, { cadence: "quarterly", cadenceWindow: w });
  const { points } = trendPoints({ snapshots: [q("W41-2026", 2, "2026-Q4"), q("W40-2026", 30, "2026-Q3")], goalId: "g", spec: { widget: "MERGED_COUNT" } });
  assert.deepEqual([points[1].joins, points[1].restart], [false, "quarter"]);
});

test("one reading is counted, not drawn", () => {
  assert.equal(trendPoints({ snapshots: [snap("W45-2026", 81)], goalId: "g", spec }).readings, 1);
});
```

- [ ] **Step 2: Add the file to `test:regression`, run it** — Expected: FAIL, module not found.
- [ ] **Step 3: Implement**, using `readSide` for values and text and `weeksBetween` for `x`.
- [ ] **Step 4: Run** it and `src/features/snapshots/compare-weeks.test.js` — Expected: PASS, the second one unchanged.
- [ ] **Step 5: Build `WeeklyTrendPiece`** as hand-rolled SVG from tokens (like `LineSpark`; Recharts stays with the snapshots page). Badge "From your snapshots". The marked week uses `--spark-alert` for its dot and `--peach-text` for its label. The SVG has an `aria-label` naming the first, marked and last readings. A goal that no longer exists reads "This goal is no longer there." A restart reads "New quarter" at the break. Fewer than two readings: "1 week saved so far. A trend needs two." or "No weeks saved yet." Give it loading and error states from `useSnapshots()`, and an "Open in Snapshots" link.
- [ ] **Step 6: Run** `npm run test:regression` — Expected: PASS.
- [ ] **Step 7: Commit** `git commit -m "Draw a goal's saved weeks as a piece"`

---

### Task 6: Home rearranges

**Files:**
- Create: `apps/web/src/features/goals-flow/arrange-layout.js`, `arrange-layout.test.js`, `focus-card.jsx`, `arranged-home.jsx`
- Modify: `goals-map-home.jsx`, `map-cards.jsx`, `index.js` (same folder), `apps/web/package.json`

**Interfaces:**
- Consumes: `useArrangement`, `useOffersArrangement`, `getPieceRenderer`, `clearArrangement`.
- Produces:
  ```js
  // arrange-layout.js
  export function layoutArrangement({ width, height, goalIds, focus, pieces, heights, padBottom });
  // pieces: [{ key, goalId|null }]; heights: { [pieceKey]: px } measured, 280 until known
  // → { mode: "columns"|"list", rects: { [`g:${id}` | pieceKey]: { x, y, w, h } }, more: { count, rect } | null,
  //     links: [{ from: `g:${id}`, to: pieceKey, x1, y1, x2, y2 }], height }
  export function arrangedGoals(treeRows, focus); // { focus: [{ id, item|null }], others: item[] } — every goal, whatever filter is on
  export const FOCUS_H = 316, MINI_H = 62;
  // index.js: export { GoalFocusCard, GoalFocusById }   // <GoalFocusById goalId /> reads useGoalRows(), for the layer
  ```

- [ ] **Step 1: Write the failing tests**

```js
const run = (over) => layoutArrangement({ width: 1360, height: 780, goalIds: ["a", "b", "c", "d", "e"], focus: ["a"], pieces: [], heights: {}, padBottom: 200, ...over });
const apart = (p, q) => p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;

test("nothing overlaps or leaves the page, for every mix and size", () => {
  for (const width of [1100, 1360, 1920])
    for (const goals of [1, 5, 30])
      for (const focus of [0, 1, 2])
        for (const n of [0, 1, 2, 3, 4]) {
          const goalIds = Array.from({ length: goals }, (_, i) => `g${i}`);
          const pieces = Array.from({ length: n }, (_, i) => ({ key: `p${i}`, goalId: goalIds[0] }));
          const r = run({ width, goalIds, focus: goalIds.slice(0, focus), pieces, heights: { p0: 900 } });
          const all = [...Object.values(r.rects), ...(r.more ? [r.more.rect] : [])];
          for (const q of all) assert.ok(q.x >= 0 && q.x + q.w <= width && q.y >= 0 && q.y + q.h + 200 <= r.height);
          all.forEach((p, i) => all.slice(i + 1).forEach((q) => assert.ok(apart(p, q))));
        }
});

test("one goal and a piece: the goal left, the piece right and wider, joined", () => {
  const r = run({ pieces: [{ key: "p", goalId: "a" }] });
  assert.ok(r.rects["g:a"].x < r.rects.p.x && r.rects["g:a"].w < r.rects.p.w);
  assert.deepEqual(r.links.map((l) => [l.from, l.to]), [["g:a", "p"]]);
});

test("two goals alone stand side by side; a piece with no goal in focus is centred and unjoined", () => {
  const two = run({ focus: ["a", "b"] }).rects;
  assert.equal(two["g:a"].y, two["g:b"].y);
  assert.equal(two["g:a"].w, two["g:b"].w);
  const alone = run({ focus: [], pieces: [{ key: "p", goalId: "a" }] });
  assert.equal(Math.round(alone.rects.p.x + alone.rects.p.w / 2), 680);
  assert.deepEqual(alone.links, []);
});

test("goals that don't fit the row are counted", () => {
  const r = run({ goalIds: Array.from({ length: 30 }, (_, i) => `g${i}`), focus: ["g0"] });
  const minis = Object.keys(r.rects).length - 1;
  assert.equal(minis + r.more.count, 29);
  assert.equal(run({}).more, null);
});

test("focus finds a goal in any objective, and says when one is gone", () => {
  const item = (id) => ({ goal: { id } });
  const tree = [{ l2s: [item("a")] }, { l2s: [item("b"), item("c")] }];
  const g = arrangedGoals(tree, ["b", "gone"]);
  assert.deepEqual(g.focus.map((f) => [f.id, Boolean(f.item)]), [["b", true], ["gone", false]]);
  assert.deepEqual(g.others.map((i) => i.goal.id), ["a", "c"]);
});

test("under the map's width it is one column: focus, pieces, the rest", () => {
  const r = run({ width: 700, pieces: [{ key: "p", goalId: "a" }] });
  assert.equal(r.mode, "list");
  assert.ok(r.rects["g:a"].y < r.rects.p.y && r.rects.p.y < r.rects["g:b"].y);
});
```

- [ ] **Step 2: Add the file to `test:regression`, run it** — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `layoutArrangement`.** Content width is at most 1120, centred, with 24 between cards and 64 between the columns. The goals column takes 35%. Minis are at least 220 wide in one row. In list mode every other goal is listed, so `more` is null.
- [ ] **Step 4: Run** the test — Expected: PASS.
- [ ] **Step 5: Build `GoalFocusCard({ item, href, style })`** in `focus-card.jsx`: title, status and tier badges, `standsLine`, target, and due date, from the row that `GoalCard` receives. The whole card links to the goal's page. Export a `MiniGoalCard` from `map-cards.jsx` with the title and status label, linking the same way.
- [ ] **Step 6: Build `ArrangedHome`** and mount it from `GoalsMap` when `isShowing(arrangement)`:
  - Goals come from `arrangedGoals(treeRows, focus)`, never the filtered rows. `objectiveId` and `scrollTop` stay in `GoalsMap`, and the scroller's position is set back on return.
  - A focus id with no matching goal draws a card saying "This goal is no longer there."
  - Goal cards travel from their map rect to their new rect over 700ms `cubic-bezier(0.16, 1, 0.3, 1)`; objectives, toolbar, caption and connectors fade out. Pieces enter with `flyParts` on their own wrapper only. No motion under `prefers-reduced-motion`.
  - Each piece is `const Piece = getPieceRenderer(); <Piece piece={p} />` in an absolutely placed wrapper keyed by `p.key` and measured with a `ResizeObserver`. A piece's `goalId` for the layout comes from the piece, or for a plan action from `onGoal(goalId)`, which the renderer calls when known.
  - Tab order: focus cards, pieces, minis, "12 more goals" (which calls `clearArrangement()`).
  - `useOffersArrangement(Boolean(map) && hasL2s)`.
- [ ] **Step 7: Run** `npm run test:regression` and `npm run build:web` — Expected: PASS.
- [ ] **Step 8: Commit** `git commit -m "Rearrange Home around what the agent brings"`

---

### Task 7: The dock, the layer, and the end of the split

**Files:**
- Create: `apps/web/src/features/agent/{exchange,history-list,card-piece}.jsx`, `apps/web/src/components/shell/{agent-pieces,agent-layer}.jsx`
- Delete: `apps/web/src/features/agent/agent-stage.jsx`
- Modify: `apps/web/src/features/agent/{agent-dock,turn,card-frame}.jsx`, `conversation.js`, `index.js`, `components/shell/{agent-presence.jsx,agent-place.js}`, `app/globals.css`
- Test: `apps/web/src/components/shell/agent-shell.test.js`, `apps/web/src/features/agent/agent.test.js`

**Interfaces:**
- Consumes: everything above; `PlanActionPiece`, `keepPlanMove`, `WeeklyTrendPiece`, `GoalFocusById`, `replayTurn`, `showExchange`, `noteFromPage`.
- Produces:
  ```js
  // agent-place.js
  export function piecesPlace({ pieces, onPage, canRearrange, wide });  // null | "page" | "layer" | "dock"; pieces: any goal in focus or piece
  export function escapeStep({ open, showing });                          // null | "restore" | "close"
  export function logoPlace({ …, showing });                              // showing → "dock"
  // features/agent
  <AgentDock open suggestion={{ line, status, onUndo, onKeep }|null} onPutBack={fn|null} notice inDock={node|null} />
  <CardPiece piece />                                                     // Part + markUsed
  // agent-pieces.jsx: <AgentPiece piece onGoal />, registered with setPieceRenderer at module load
  ```

- [ ] **Step 1: Write the failing tests** (and delete the `stageTurn` test)

```js
test("pieces go on a page that can be rearranged, else over it, else in the dock", () => {
  const at = (over) => piecesPlace({ pieces: true, onPage: false, canRearrange: false, wide: true, ...over });
  assert.equal(at({ canRearrange: true }), "page");
  assert.equal(at({ canRearrange: true, wide: false }), "page");
  assert.equal(at({}), "layer");
  assert.equal(at({ wide: false }), "dock");
  assert.equal(at({ pieces: false }), null); // a move carried to Plan leaves the page uncovered
  assert.equal(at({ onPage: true }), null);
});

test("Esc restores the page first and closes the dock second", () => {
  assert.equal(escapeStep({ open: true, showing: true }), "restore");
  assert.equal(escapeStep({ open: true, showing: false }), "close");
  assert.equal(escapeStep({ open: false, showing: false }), null);
});

test("the logo stands in the dock while something is showing", () => {
  assert.equal(logoPlace({ onHome: true, showing: true }), "dock");
  assert.equal(logoPlace({ onHome: false, showing: true }), "dock");
});
```

- [ ] **Step 2: Run** `cd apps/web && npx tsx --test src/components/shell/agent-shell.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement the three functions and run again** — Expected: PASS.
- [ ] **Step 4: Rebuild the dock's inside.** `Exchange` shows one turn: question in 12.5px muted, answer (`max-h-[40vh]`, scrolls), then `inDock` pieces, choices, approval, page link, step, error and retry, all from the existing parts of `turn.jsx`. Beside it:
  - `suggestion` → "Not saved yet", **Undo**, **Keep** (disabled while saving; `failed` shows its line and keeps both).
  - else `onPutBack` → **Put it back**.
  - `notice` → the dropped-move line.
  - A history button (only when there is an earlier exchange) opens `HistoryList`: questions newest first and "Start over". Esc closes an open list before anything else. Picking one calls `showExchange(id)` and `applyArrangement(() => replayTurn(turn))`; if a move was waiting, set its notice. App pieces are redrawn from today's data; a card shows what it held when it was made.
  - An `aria-live="polite"` line names what is now on the page, once per change.

  `Turn` keeps working for `AgentHome`, without `aside`, `staged` and `onStage`.
- [ ] **Step 5: `CardPiece`** wraps `Part`. It calls `markUsed(piece.key)` on `pointerdown` or `keydown` inside a view, and for an iframe on window `blur` when `document.activeElement` is that iframe.
- [ ] **Step 6: Rework `agent-presence.jsx`:**
  - `showing` is `isShowing(arrangement)`; `piecesPlace` gets only whether there are goals in focus or pieces, so a carried move opens the dock without covering Plan.
  - `open = (wanted || showing) && !onPage`. The scrim shows only when nothing is showing. An outside press closes only when nothing is showing.
  - The logo in place `dock` follows a 52px slot at the dock's left end through CSS variables set by a `ResizeObserver` on the dock. Pressing it focuses the input.
  - Put it back, "restore", and Undo on Home follow the spec: Undo leaves the piece; Put it back clears all and calls `showExchange(null)`, with focus to the logo.
  - Keep: `setSuggestion({ status: "saving" })` → `keepPlanMove` → `kept`: `setSuggestion(null)`, line "Kept. Your plan is saved."; `changed`: `setSuggestion(null)` and its line; `failed`: `status: "failed"` and its line. Kept and undone both call `noteFromPage`, e.g. "The user kept the move of action a1 to 2026-12-03. It is saved."
  - On a change of `pathname`: `const dropped = arriveOnPage()`; toast the dropped-move line (sonner); `showExchange(exchangeAfterLeaving(turn))`; close the dock unless a move was carried.
- [ ] **Step 7: `AgentLayer`** covers the page under the header (the old `.agent-stage` box with `left: 0`, `z-index: 28`), max width 1120, centred. It draws `GoalFocusById` for each focus id, then the pieces, with bottom room for the dock. The page under it is `inert` while it is open.
- [ ] **Step 8: Remove the split:** `agent-stage.jsx`, `stageTurn`, `pickStagedTurn`, `useStagedTurnId`, the `split` props, `--agent-chat`, `.agent-dock[data-split]`, `.agent-stage`, "Showing beside". Check: `grep -rn "data-split\|agent-chat\|stageTurn\|AgentStage\|StagedTurn\|Showing beside" apps/web/src` prints nothing.
- [ ] **Step 9: Run** `npm run test:regression` and `npm run build:web` — Expected: PASS.
- [ ] **Step 10: Commit** `git commit -m "Show answers on the page and drop the split chat"`

---

### Task 8: Tell the agent, tell people, and check it in a browser

**Files:**
- Modify: `apps/api/src/modules/agent/prompt.ts`, `apps/web/src/features/docs/content/developer-guide.md`, `CLAUDE.md`
- Test: `apps/api/src/modules/agent/agent.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
test("the instructions put the page first and never call a suggestion saved", () => {
  const p = systemPrompt(false);
  assert.match(p, /arrange_page/);
  assert.match(p, /not saved until they press Keep/);
  assert.doesNotMatch(p, /beside the conversation/);
});
```

- [ ] **Step 2: Run it** — Expected: FAIL. Then replace the two sentences from "A plain answer stays in a small box" with:

  > A plain answer stays in a small box over the page. What you show goes on the page itself, around the user's own goals. Prefer arrange_page when the answer is about one or two goals, an action in their plan, or how a goal moved over the weeks; then a ready-made card; then show_view. The app context says what the page is showing: build on it when they follow up.

  and add under "Being right":

  > A date you suggest with move_to is only a preview: it is not saved until they press Keep. Say what you suggest, never that it is done. If they type "keep it", point them to the Keep button. With no saved plan, or only a draft, say so and offer to open Plan.

  Everyone gets this text, but the manager hub isn't offered the tool, so end the first passage with: "Without arrange_page, start from the ready-made card."
- [ ] **Step 3: Run** the agent tests — Expected: PASS.
- [ ] **Step 4: Docs.** Rewrite the "left third" paragraph in `developer-guide.md` for the new behaviour, including Put it back, Undo/Keep, the history button and Esc. In `CLAUDE.md` update the "Agent-first home" row, the `agent/` line and `lib/` in the tree. Run `npx tsx --test src/features/docs/docs-registry.test.js` — Expected: PASS.
- [ ] **Step 5: Everything** from the root: `npm test`, `npm run typecheck:api`, `npm run build:web` — Expected: PASS.
- [ ] **Step 6: In a browser** (local app, seeded account with an active plan and at least 3 saved weeks), light and dark, at 1440, 1000 and 390 wide:

  | Do | See |
  |---|---|
  | "Move my runbook action to December" | Goal grows, action flies out at its new date, "Not saved yet" |
  | Undo; ask again; Keep | Old date; then saved, and `/plan` shows it |
  | Change that action in a second tab, then Keep | Nothing saved, the "Your plan changed" line |
  | "When did my pass rate drop?" | Trend beside its goal, the week marked |
  | Open in Plan with a move waiting | Plan, action highlighted, Undo and Keep still there |
  | Leave by the top bar with a move waiting | Toast: the move wasn't saved |
  | Open a check-in, type, ask something else | The half-filled form is still there with its text |
  | Filter to an objective, ask about a goal outside it, Put it back | The goal shows; the filter returns |
  | Esc twice | Map back, then dock closed |
  | A card on Evidence | Full-width layer; Put it back returns to the same scroll |
  | Change page while the agent works | The answer lands on the new page with the dock open |
  | `/manager` | Unchanged |

- [ ] **Step 7: Commit** `git commit -m "Describe the rearranging page to the agent and in the guides"`
