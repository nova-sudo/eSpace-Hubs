# Goal Timeline Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four chat cards show how far along a person's goals are, what is missing and how much time is left, with a readable text version for apps without cards.

**Architecture:** `sharedGoalStatus` already computes each goal's periods and drops them; it now returns them, and `computeGoalHealth` passes them on only when asked. A new pure file, `mcp/timeline.ts`, turns periods into counts, runs and days left; `views.ts` shapes the four results; the cards and the new `mcp/text.ts` both read those results.

**Tech Stack:** TypeScript, Preact cards (MCP Apps), `node:test` through tsx, `@modelcontextprotocol/sdk`.

**Spec:** `docs/superpowers/specs/2026-12-23-goal-timeline-cards-design.md`

## Global Constraints

- Paths below are under `apps/api/` unless they start with `docs/`.
- Changes only add fields. Website and team-tool responses stay byte-for-byte the same.
- `buildCycleWindows` and `goalStatus` do not change.
- Cards: import from `../lib/index.js`; works at 340px, light and dark; no popovers, no inner scrolling, 44px targets, colours only from `cards/lib/styles.css`; a mark or label always goes with a colour.
- Results stay under 150,000 characters, all copies counted.
- Sentence case. Period words: week, month, quarter; "check-in" when goals differ or the cadence is anything else.
- API tests need `MONGO_URI=mongodb://127.0.0.1:1/x`, a 64-character `SESSION_SECRET` and a base64 32-byte `INTEGRATION_TOKEN_KEY` (placeholders). Run one file with `npx tsx --test <file>` from `apps/api`.
- New test files must be added to the `test` script in `package.json`, which lists files one by one.
- Commit with the existing nova-sudo noreply identity. Never add `.claude/settings.local.json`.

## Review Focus

1. A chat reopened after release replays an old result without the new fields: the card draws what it has, never a blank or an error. (Tasks 4 to 6)
2. Around New Year, `"W52-2025"` sorts above `"W02-2026"` as text: the newest reading is picked by year, then week. (Task 1)
3. A missing week logged late must land in that week, not today. (Task 3)
4. A long goal title or a year of weekly periods at 340px: text wraps, nothing overflows sideways. (Tasks 4, 5)
5. A goal with no start date, or a due date before its start: a row with no bar, no `NaN`. (Tasks 1, 5)

---

### Task 1: Periods, counts and readings

**Files:**
- Modify: `src/modules/manager/goal-health.ts`, `src/modules/manager/controller.ts`, `src/modules/mcp/data.ts`
- Create: `src/modules/mcp/timeline.ts`
- Test: `src/modules/manager/goal-health.test.ts`, `src/modules/mcp/timeline.test.ts` (new)

**Interfaces — Produces:**

```ts
// manager/goal-health.ts
export type PeriodState = "filled" | "settled" | "owed" | "current" | "future" | "before";
export interface GoalPeriod { key: string; label: string; start: string; end: string; state: PeriodState } // days, end inclusive
// SharedGoalStatus gains: periods: GoalPeriod[] | null   (null: automatic, not ready, no cadence)

// manager/controller.ts
computeGoalHealth(orgId, target, viewerId?, opts?: { periods?: boolean })
// with opts.periods, each goal row gains:
//   periods: GoalPeriod[] | null
//   source: { widget: string; labelMode: string | null } | null

// mcp/timeline.ts
export interface PeriodCounts { logged: number; missing: number; upcoming: number; total: number }
export interface Run { state: "logged" | "missing" | "upcoming" | "optional"; start: string; end: string }
export interface Reading { text: string; asOf: string } // asOf: "W51", or an ISO day from a packet
export function visiblePeriods(periods: GoalPeriod[], dueDate: string): GoalPeriod[]
export function periodCounts(periods: GoalPeriod[]): PeriodCounts
export function runsOf(periods: GoalPeriod[]): Run[]          // neighbours with one state joined
export function dayDiff(isoDate: string, now: Date): number | null // moved here from views.ts
export function periodWord(cadences: Array<string | null>): "week" | "month" | "quarter" | "check-in"
export function latestReading(goalId: string,
  source: { widget: string; labelMode: string | null } | null,
  snapshots: SnapshotView[],
  packet: { reading: string | null; asOf: string | null }): Reading | null
```

- [ ] **Step 1: Write the failing tests**

In `goal-health.test.ts`, reuse the first test's input (entries 2 and 9 Sep, created 1 Sep, now 29 Sep):

```ts
assert.deepEqual(s.periods!.filter((p) => p.state === "owed").length, 2);
assert.equal(s.periods!.find((p) => p.state === "current")!.end, "2026-10-03");
assert.ok(s.periods!.some((p) => p.state === "before"));
// spec { widget: "MERGED_COUNT" } → periods === null
```

In `timeline.test.ts`:

```ts
const p = (label: string, start: string, end: string, state: PeriodState) => ({ key: label, label, start, end, state });
const year = [
  p("W01", "2026-01-04", "2026-01-10", "before"),
  p("W02", "2026-01-11", "2026-01-17", "filled"),
  p("W03", "2026-01-18", "2026-01-24", "settled"),
  p("W04", "2026-01-25", "2026-01-31", "owed"),
  p("W05", "2026-02-01", "2026-02-07", "current"),
  p("W06", "2026-02-08", "2026-02-14", "future"),
];
test("counts add up and never count an optional period", () =>
  assert.deepEqual(periodCounts(year), { logged: 2, missing: 1, upcoming: 2, total: 5 }));
test("a period starting after the due date is dropped, an owed one never is", () => {
  assert.deepEqual(visiblePeriods(year, "2026-02-03").map((x) => x.label), ["W01", "W02", "W03", "W04", "W05"]);
  assert.deepEqual(visiblePeriods(year, "2026-01-20").map((x) => x.label), ["W01", "W02", "W03", "W04"]);
  assert.equal(visiblePeriods(year, "").length, 6);
});
test("runs join neighbours with one meaning", () =>
  assert.deepEqual(runsOf(year).map((r) => [r.state, r.start, r.end]), [
    ["optional", "2026-01-04", "2026-01-10"], ["logged", "2026-01-11", "2026-01-24"],
    ["missing", "2026-01-25", "2026-01-31"], ["upcoming", "2026-02-01", "2026-02-14"]]));
test("words", () => {
  assert.equal(periodWord(["weekly", null, "weekly"]), "week");
  assert.equal(periodWord(["weekly", "monthly"]), "check-in");
  assert.equal(periodWord(["biweekly"]), "check-in");
  assert.equal(periodWord([]), "check-in");
});
```

`latestReading` tests: snapshots `W52-2025` (80) and `W02-2026` (92) for `FIRST_PASS_RATE` give `{ text: "92%", asOf: "W02" }` in either order; a newest snapshot with `cumulative: null` falls back to the one before; `LEAD_TIME` gives `null`; a packet `{ reading: "95%", asOf }` later than the snapshot's `capturedAt` wins; `source: null` gives `null`.

- [ ] **Step 2: Run both files.** Expected: FAIL, `periods` undefined and module not found.

- [ ] **Step 3: Implement.** `sharedGoalStatus` maps `cycle.windows` (`end - 1` ms as the inclusive day). `computeGoalHealth` adds the two row fields only under `opts.periods`; `mongoMcpData.goalHealth` passes `{ periods: true }`, `team-data.ts` and the website handlers do not. `latestReading` reads `goalReadings[goalId].cumulative`, rounds to one decimal, and uses this unit map; any widget not in it returns `null`:

| Widget | Text |
|---|---|
| `FIRST_PASS_RATE`, `LINKAGE`, `ASSISTED_SHARE`, `LABEL_SHARE`, `DEFECT_RATE` | `92%` |
| `ASSISTED_SHARE` or `LABEL_SHARE` with `labelMode: "count"` | `12 PRs` |
| `MERGED_COUNT` | `4 merged PRs` |
| `TURNAROUND` | `19.5 h` |
| `RESTORE_TIME` | `45 min` |
| `REVIEW_ROUNDS` | `2.1 comments a PR` |

- [ ] **Step 4: Run both files, then `npm run typecheck`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): keep each goal's periods for the chat cards`

### Task 2: The four results

**Files:**
- Modify: `src/modules/mcp/views.ts`, `src/modules/mcp/server.ts`
- Test: `src/modules/mcp/mcp.test.ts`

**Interfaces**
- Consumes: everything Task 1 produces.
- Produces (existing fields all stay):

```ts
goalHealthView(health, tree: GoalTreeView, snapshots: SnapshotView[], now: Date)
// + timeline: { start: string | null; end: string | null; today: string; daysLeft: number | null;
//     sharedDue: boolean; counts: PeriodCounts; word: string; gradedBy: { ai: number; manager: number } }
//   daysLeft: to the shared due date, else to the nearest one not yet past, else to the latest
// each goal + { startDate, dueDate, automatic: boolean, counts: PeriodCounts | null,
//     runs: Run[] | null, reading: Reading | null }

goalListView(tree, includeShared, health: GoalHealth)
// each goal + { status: string | null, statusLabel: string | null, tier: { tier, source, gradedAt } | null }

whatsNext(args)   // same args
// NextAction + { group: "overdue" | "due_soon" | "other"; missing?: number; nothingLeft?: true }
// result + groups: { overdue: number; due_soon: number; other: number }  (before the limit)

export function goalDetailView(args: { detail: GoalDetail; spec: Record<string, unknown> | null;
  health: GoalHealth; tree: GoalTreeView; snapshots: SnapshotView[]; now: Date })
// = { ...detail, howToLog, timeline: { startDate, dueDate, daysLeft, word, counts: PeriodCounts | null,
//     periods: Array<GoalPeriod & { canLog: boolean }> | null, reading, automatic, delegated } }
export type GoalDetailView = ReturnType<typeof goalDetailView>;
```

- [ ] **Step 1: Write the failing tests** in `mcp.test.ts`, extending the `row()` helper with `periods: null, source: null`:
  - `goalHealthView`: one goal with 2 filled, 1 owed, 1 future and one automatic goal gives `timeline.counts` `{ logged: 2, missing: 1, upcoming: 1, total: 4 }`; two different due dates give `sharedDue: false`; a goal without dates keeps `runs` and does not set `timeline.start` to an empty string.
  - `goalListView`: `g3` carries status `behind`; a goal missing from health carries `null`.
  - `whatsNext`, one assertion each:

| Goal | Expected |
|---|---|
| `logged: { done: 2, due: 5, owed: 3 }`, status `exceeding` | `overdue`, `missing: 3` |
| past due, `entryCount: 0`, not automatic | `overdue` |
| past due, on pace, nothing owed, has entries | not listed |
| due in 4 days, all periods filled | `due_soon`, `nothingLeft: true`, message `Everything is logged. Due in 4 days.` |
| due in 4 days, automatic | `due_soon`, `automatic: true` |
| `not-logged`, due in 6 months | `other` |
| `behind` from a Not achieved grade, nothing owed, due in 6 months | `other` |
| delegated | not listed |

  - Order is overdue, due soon, other, notifications last; inside a group, worst status then nearest date. Update the existing order test to `g3, g1, g2, notifications`.
  - `goalDetailView`: `canLog` is true for owed and current periods of a COUNTER; for `DATE_LOG` and `RECURRING_MILESTONE` it is true for the current period only; it is false for filled, settled, future and optional periods, and for every period of a delegated goal.
- [ ] **Step 2: Run `mcp.test.ts`.** Expected: FAIL on the new fields.
- [ ] **Step 3: Implement.** `canLog` for past periods is false for `DATE_LOG`, `MILESTONE` and `RECURRING_MILESTONE`: their tools stamp the entry with today. `missing` comes from `row.logged?.owed`. In `server.ts`, load snapshots with `listSnapshots(principal, 60)` and turn a failure into `[]`, so automatic goals fall back and the card still loads.
- [ ] **Step 4: Add a test** that `goal_health` still answers when `data.listSnapshots` throws. Run `mcp.test.ts` and `mcp-cards.test.ts` (its exact `whats_next` result gains `group` and `groups`). Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): add timeline data to goal results`

### Task 3: Log into a chosen period

**Files:**
- Modify: `src/modules/mcp/forms.ts`, `src/modules/mcp/form-tools.ts`, `cards/shared/form.tsx`
- Test: `src/modules/mcp/mcp-forms.test.ts`

**Interfaces — Produces:** `open_check_in` takes `date?: "YYYY-MM-DD"` ("With goal_id, for a reading: the day it is for."); `LogFormInput.day?: string`; `GoalForms` takes `period?: string` and `date?: string` and passes both on.

- [ ] **Step 1: Write the failing test**

```ts
const form = logForm({ goal, spec: { widget: "COUNTER", manual: { cadence: "weekly" } }, entries: [], answers: {}, now, day: "2026-11-14" });
const day = form.fields.find((f) => f.path[0] === "date")!;
assert.equal(day.value, "2026-11-14");
assert.equal(day.always, true);  // sent even when the user leaves it alone
assert.notEqual(day.more, true); // visible, so the user sees which week they are filling
```

Also: without `day` the field is unchanged; `open_check_in` with a future `date` is a tool error reading "A reading can't be for a future date."
- [ ] **Step 2: Run it.** Expected: FAIL, value is today.
- [ ] **Step 3: Implement**, passing `day` through `formsFor`.
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): open a log form for a past period`

### Task 4: Single goal card

**Files:**
- Create: `cards/lib/timeline.tsx` (exported from `cards/lib/index.ts`)
- Modify: `cards/lib/styles.css`, `cards/shared/goal-view.tsx`, `cards/views/goal.tsx`, `cards/fixtures/goal.json`

**Interfaces — Produces:**

```tsx
PeriodGrid({ periods }: { periods: GoalPeriod[] })            // 12 to a row, one role="img" label naming missing periods
TimelineBar({ start, end, today, runs, kind, label }: { start: string; end: string; today: string;
  runs: Run[] | null; kind: "periods" | "elapsed"; label: string })  // renders nothing unless start < end
TierSteps({ tier }: { tier: Tier | null })                    // four steps, current one named
daysLeftText(days: number | null): string                     // "8 days left", "1 day left", "Ends today", "Ended 3 days ago", ""
```

- [ ] **Step 1: Add fixtures** to `goal.json`: behind (12 weeks, W46 and W48 owed, W52 current, W53 future), all logged, automatic with a reading, delegated, no tracker, ended, Role model, daily tracker with 200 periods, a very long title, and one old result with no `timeline`.
- [ ] **Step 2: Build the pieces and reorder `GoalBody`** as the spec's card 3 lists. `periods.length > 53` or a daily cadence uses `TimelineBar`. Dated rows: missing (5, then "Show N more"), current, next, end date. A row's **Log** shows when `canLog && canWrite` and opens `GoalFormCard` with `period: key` for a `COMPOSED` tracker, otherwise `date: end` for a missing period and no date for the current one. The meter moves under the timeline as "This week: 4 of 6 PRs", using the period's label when it isn't the current one.
- [ ] **Step 3: Remove Log on delegated goals** by adding `!d.spec?.delegated` to the footer's condition.
- [ ] **Step 4: Check** `npm run typecheck`, then `PORT=4137 npm run cards:preview` and view every fixture at 340px and 640px, light and dark. Expected: nothing overflows, the delegated card has no button, the old result still draws, and Log on W46 opens a form dated 14 Nov.
- [ ] **Step 5: Commit** `feat(cards): show a goal's timeline and next level`

### Task 5: Goal timeline card

**Files:**
- Modify: `cards/views/goal-health.tsx`, `cards/fixtures/goal-health.json`

**Interfaces — Consumes:** `goalHealthView` from Task 2; `TimelineBar`, `daysLeftText` from Task 4.

- [ ] **Step 1: Add fixtures:** all on track (24 of 24, one delegated, three automatic), behind, needs setup, mixed cadences with different due dates, a goal with no dates, seven goals, no goals, and one old result with no `timeline`.
- [ ] **Step 2: Rebuild the view.** Headline, first that applies: "3 weeks missing" (the word from `timeline.word`) · "2 goals need setup" (setup and no-tracker together) · "Nothing missing". The sub line holds the days left; with different due dates it reads "Next goal ends in 8 days". Figures: logged `x/y`, missing, graded `x/y` with "By AI", "By your manager" or "3 by AI, 1 by your manager". Hide the first two when `counts.total` is 0. One row per goal, worst status first, five then "Show N more", each opening `GoalView`. Beside the title: the reading and its week, "Automatic", "Delegated", or `x/y`. The filters go.
- [ ] **Step 3: Check** as in Task 4, step 4. An old result shows title and status rows with no bars.
- [ ] **Step 4: Commit** `feat(cards): turn goal health into a timeline`

### Task 6: Your goals and What's next

**Files:**
- Modify: `cards/views/goals.tsx`, `cards/views/whats-next.tsx`, `cards/shared/goal-view.tsx` (`GoalActions` kind), `cards/fixtures/goals.json`, `cards/fixtures/whats-next.json`

- [ ] **Step 1: Add fixtures.** Goals: graded, ungraded, one shared due date, different ones, and an old result. What's next: overdue and due soon together, only due soon, nothing left to log, caught up, an old result without `group`.
- [ ] **Step 2: Goals.** Row sub line is the status label; the badge is the grade, or "No grade yet". When all due dates match, the header reads "5 goals, all due 31 Dec" and rows drop the date. Without `status` the row stays as it is today.
- [ ] **Step 3: What's next.** Title: "N overdue", else "N due soon", else "You're all caught up" when nothing is listed, else "What's next". Sections "Overdue", "Due soon", "Other", empty ones left out; an action without `group` goes in "Other". The first overdue goal is a peach block with the primary button, every other button is secondary. No button for `automatic` or `nothingLeft`. A goal graded Not achieved with nothing missing gets "Open".
- [ ] **Step 4: Check** as in Task 4, step 4.
- [ ] **Step 5: Commit** `feat(cards): show status in goals and group what's next`

### Task 7: Text version

**Files:**
- Create: `src/modules/mcp/text.ts`
- Modify: `src/modules/mcp/server.ts`
- Test: `src/modules/mcp/text.test.ts` (new), `mcp.test.ts`, `mcp-cards.test.ts`, `mcp-http.test.ts`

**Interfaces — Produces:** `healthText`, `goalsText`, `goalText`, `nextText`, each taking its view's result and returning a string; `run(tool, body, text?: (result) => string)`.

- [ ] **Step 1: Check what the terminal shows.** In the scratchpad, write a throwaway stdio MCP server with one tool returning `content: [readable text, JSON text]` plus `structuredContent`, and call it from an interactive `claude --mcp-config <file>` in the Terminal panel. Record what is on screen, collapsed and expanded, in the spec under "Text version". If only the structured part shows, step 4 also puts the text in as its first field, `summary`. Delete the server.
- [ ] **Step 2: Write the failing tests.** `healthText` for one goal behind, one automatic, one delegated equals exactly:

```
2 weeks missing. 8 days left.
Logged 8/12. Missing 2. Still to come 2. Graded 1/3, by AI.

Raise merged PR throughput: 8/12 logged, 2 missing. Behind. Achieved.
First-Review Pass Rate: 92% (W51). Automatic. No grade yet.
Dev Environment Restoration: Delegated. No grade yet.
```

  Also: `goalText` names each missing period with its dates ("Missing: W46 (8 to 14 Nov), W48 (22 to 28 Nov)") and the end date; `nextText` prints its groups; 40 goals give at most 25 lines ending "and N more goals"; missing periods past ten end "and N more".
- [ ] **Step 3: Run `text.test.ts`.** Expected: FAIL, module not found.
- [ ] **Step 4: Implement**, with these four tools returning `{ content: [text, JSON], structuredContent }`. Every other tool is unchanged. Change the tests' `parse` helpers to read the last text block, and the "results stay JSON text" test to expect two blocks for `whats_next` and one for `list_evidence`.
- [ ] **Step 5: Run the full checks side by side:** `npm run typecheck`, `npm run test:api`, `npm run test:shared`, `npm run test:regression` from the repo root. Expected: all PASS.
- [ ] **Step 6: Update the docs.** `cards/README.md`: these four tools return readable text first and the data after it, and how to pass `text` to `run`. `CLAUDE.md`, MCP row: goal health is the timeline card, and the four tools carry a text version.
- [ ] **Step 7: Commit** `feat(mcp): add a readable text version of goal results`

After release: open the four cards in the desktop app and the text in a terminal, with the user's real goals.
