# The Plan page rearranges around the agent's answer

Date: 2026-12-24 · Status: approved in chat

Builds on [the page is the agent's playground](2026-12-24-page-as-playground-design.md),
which shipped for Home. Everything there still holds (the dock, Keep and Undo,
Put it back, history) unless this document says otherwise. It moves Plan ahead of
"more pieces" in that document's order.

## Intent

Plan is one long timeline: past days, today, the days and weeks ahead, the end of
the cycle. When you ask the agent about it today, the answer covers it with a layer
that redraws a few of the same actions. The timeline should answer instead: the
actions the answer is about stay, and the time between them folds away.

It fails if a fold hides that something is late, if the order of the dates is
lost, or if the page can't be put back in one step.

Not goals: moving several actions in one suggestion, dragging, adding or removing
actions through the agent on the page, changing the editor behind "Change plan".

## Approaches

1. **Fold the timeline (picked).** Dates stay in order and actions far apart
   come close enough to compare. Folding rows is new work.
2. Highlight and scroll to them. Least work, but two actions a month apart never
   fit on one screen.
3. Swap the timeline for a short list of the matches. Easy to read, but it loses
   what is around each date, which is the reason to be on this page.

## What the person sees

"What's left for my CI goal?" on a plan with 14 actions:

```
 Keep CI build pass rate at 90%+          2 actions left · 1 done

          ┆  5 done · Dec 2 – 16                          Show
 Dec 18   ●  [ ] Fix the two flaky suites              Late
 Today    ●  5 of 14 actions done · Next: ...
          ┆  3 more actions · Dec 26 – 29                 Show
 Dec 30   ○  [ ] Write the runbook
          ┆  4 more actions · No date, Dec 31             Show
```

- **What stays open:** every row with an action the answer names, and Today,
  always. In an open row the other actions stay too, dimmed but readable, because
  they are what a date competes with.
- **What folds:** each run of other rows becomes one line with its number of
  actions and dates. If any are late, the line says how many. Pressing it opens
  that run in place and leaves the rest folded.
- **A goal in focus** brings forward all its open actions. Its title, how many are
  left and how many are done stand above the timeline, and the title opens the
  goal's page. With no actions in the plan, that line says so.
- **A weekly trend or a card** stands above the timeline at full width, never in a
  column beside it. The folded timeline is short, so both stay close. If the answer
  names no goal or action, nothing folds.
- **Ticking** works as it does now, on every action in view.
- **Phones** fold the same way, in the page. Nothing moves into the dock.
- The page scrolls to the first thing the answer brought. Put it back and Esc
  return to the scroll position from before, with every fold gone and "Hide done"
  as it was.

### Moving a date

- The action slides from its old day to the new one, marked "Moved from Dec 23".
  A thin outline stays on the old day until Keep or Undo.
- Both days stay open with whatever else is due on them.
- After Keep, the page stays folded and the dock says it is saved.
- Ticking the action while its move waits drops the move, and the dock says so.
- **Open in Plan** from another page still opens the whole plan, unfolded, with
  the move highlighted. The person asked for the plan, not for an answer.

### When it can't fold

- **The editor is open** (Change plan, a draft, or no plan yet): pieces show in the
  layer, as today. While there are unsaved edits, Keep is off and the dock says
  "Save or cancel your changes first", since saving the move would make those
  edits out of date.
- **Change plan pressed while folded:** the page is put back first, and a waiting
  move is dropped with the usual line.
- **Loading, failed or empty plan:** the layer, as today.

## How it works

- **`arrange_page` gets one more list:** `actions`, up to 8 action ids, for answers
  like "what should I do this week?" that three pieces can't hold. The server
  checks each one as it does a plan action today: in the active plan, not done.
- On Plan, `plan_action` pieces are drawn as the actions themselves, not as cards.
- **On other pages**, for example when an answer is picked from the history on
  Home, the first actions show as plan action pieces up to the limit of three,
  with Open in Plan for the rest.
- **What to fold** is a pure function beside `buildTimeline`: rows, named actions
  and opened folds in, rows and folds out. It never changes the dates or order.
- `completion-plan` tells the shell it can rearrange only while the timeline is on
  screen, the way Home does. The shell still decides which component draws a trend
  or a card, so no feature imports another.
- The agent is told about the actions in view, and its guide says to name actions
  on Plan and not list them again in words.
- It can judge clashes only from the plan and from what the person tells it. The
  app holds no release dates.
- No new endpoint, collection or stored data.

## Accessibility and motion

- A fold is a button that says whether it is open. Focus stays in the input when
  the page folds, and what is showing is announced once.
- Dimmed text still meets the contrast rules in light and dark.
- With reduced motion nothing slides; rows appear where they belong.

## Checks

- Unit tests for the fold: none, one and eight named actions; late ones inside a
  fold; Today and the last day; undated actions; Hide done on; a moved action whose
  new day had no row.
- Agent tests: an unknown or done action moves nothing, and nothing is saved.
- In a browser at 1440, 1000 and 390 wide: the goal question, a week question, a
  move with Undo and with Keep, ticking while a move waits, unsaved edits in the
  editor, Open in Plan, and Put it back from halfway down the page.

## Left to the builder

Sizes, timings, and how strongly the other actions are dimmed.
