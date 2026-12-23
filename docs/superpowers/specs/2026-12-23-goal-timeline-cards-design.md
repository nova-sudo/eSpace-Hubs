# Chat cards: goal timeline and clearer goal status

Date: 2026-12-23 · Status: approved in chat

## Intent

Someone who asks about their goals in chat should see within a few seconds how
far along they are, what is missing, what is left and how much time remains.
Today's cards are tidy lists: they name a status but not the road to the end of
the cycle, and nothing stands out.

Goals
- Four redesigned cards: goal timeline, your goals, single goal, what's next.
- A readable text version of the same answers for apps that can't show cards,
  such as Claude Code in a terminal.

Not goals: website changes, manager cards, forms, new grading or status rules,
a forecast of the final grade.

It fails if a bar makes a goal look further along than it is, if something
optional is called missing, or if a week with nothing to do gets a button.

## Approaches

1. **Put the timeline in the existing cards (picked).** The goal health card
   becomes the timeline and the single goal card gets its own. No new tool, and
   asking about goal health keeps working. The goal health result grows a little.
2. A separate timeline tool and card. Clean split, but two cards would answer
   "how am I doing?" and the assistant would have to choose.
3. Restyle only. Quickest, but does not show what is missing or left.

## Shared rules

- **Period states** come from `buildCycleWindows`, unchanged:

  | State | Shown as | Counts as |
  |---|---|---|
  | filled, settled | mint, tick | logged |
  | owed | peach, "!" | missing |
  | current, empty | ink outline, dot | still to come |
  | future | thin outline | still to come |
  | before | faint, no mark | nothing: optional, never missing |

  A mark or a label always goes with the colour.
- "Logged" is `x of y`: y is every period that counts. Missing and still to
  come are given separately, so the three add up to y.
- Most trackers run over the whole calendar year, even when the goal ends
  sooner. A current or future period that starts after the due date is left out
  of y and off the timeline. Every owed period stays, so "missing" always agrees
  with the Behind status. The axis stretches to fit any owed period outside the
  goal's dates. `buildCycleWindows` itself does not change.
- Use the goal's own period word (week, month, quarter). When goals on one card
  use different ones, say "check-ins".
- Days left counts from today to the due date, in the same UTC days `dayDiff`
  uses. Past the date it reads "Ended 3 days ago".
- A bar for an automatic or delegated goal shows time passed, not progress. It
  never carries a percentage of its own, and its label says "Automatic" or
  "Delegated".
- An automatic goal shows its latest saved reading and its week ("92%, W51"),
  from the newest snapshot holding one, or the review packet reading goal health
  already uses if that is newer. It is the number the goal is compared with its
  target on. Snapshots hold no unit, so units come from a small map per automatic
  tracker; one not in the map, or with no reading, shows "Measured
  automatically". No live provider call is made.
- Grades say who gave them. AI grades are never presented as final.
- Look: existing card rules and tokens in `cards/lib/styles.css`; works at 340px,
  light and dark; no popovers, no inner scrolling, 44px targets.

## The cards

### 1. Goal timeline (`goal_health`)
- Headline, first that applies: "N check-ins missing" · "N goals need setup" ·
  "Nothing missing". Days left goes with it when all goals share a due date;
  otherwise the nearest due date is named.
- Three figures: logged, missing, goals graded (with "by AI" or "by your
  manager" beneath, or both counts).
- One bar per goal on a shared axis, from the earliest start to the latest due
  date, with a line for today. Goals with periods show runs of logged, missing
  and upcoming time. A goal with no dates has no bar, only its row.
- Order: worst status first, as now. Five goals, then "Show N more".
- A row opens the goal. The status filters go.

### 2. Your goals (`list_goals`)
- Grouped by objective, as now. Each row gains its status and grade; "No grade
  yet" when there is none. Weights stay on the objective.
- The due date moves to the header when every goal shares it.

### 3. Single goal (`get_goal`)
In this order:
1. Title and grade, then the reason in one or two lines with who and when.
2. A four-step level bar, current level marked. No grade: no step marked.
3. "Next": what the next level takes, in words. At Role model this block goes.
   "See all four levels" opens the full list. No meter here: a tracker has one
   numeric target, not one per level, so a full meter could sit beside a level
   not yet reached. The meter moves to step 4, named for its period ("This week:
   4 of 6 PRs").
4. Timeline: three figures, one box per period (12 to a row), then dated rows
   for missing periods, the current one, the next one and the end date. Up to
   five missing, then "Show N more".
5. The evidence and entries shown today.

- **Log** appears on a missing or current period only if the tracker accepts an
  entry for it. It opens the existing form on that period: the period itself for
  a plan, a date inside it for a reading.
- The general Log or Set up button stays at the foot of the card for every
  tracker the user can log on, so one-time, per-incident and second entries work
  as today. Delegated and automatic goals have none.
- Daily trackers, and any goal with more than 53 periods, show the bar from card
  1 in place of the boxes. Their result carries runs, plus only the missing,
  current and next periods: a daily year in full comes too close to the size limit.
- Goals without periods (automatic, one-time, per-incident) skip step 4's boxes
  and show the reading and end date.
- A delegated goal shows who-judges text and no Log button. This fixes the
  button it can show today.

### 4. What's next (`whats_next`)
- Groups, first match wins, empty ones left out:
  - **Overdue:** any missing period, or past the due date and never logged. This
    includes a goal graded Over achieved or Role model, which is left out today;
    otherwise this card would say "all caught up" beside "3 missing".
  - **Due soon:** due within 14 days.
  - **Other:** setup, no tracker, nothing logged yet, graded Not achieved with
    nothing missing (its button opens the goal), and notifications.
  - Past the due date with everything logged: not listed.
- A goal with missing periods opens the goal rather than a log form: a plain log
  is for today, and the goal has a Log for each missing period.
- Headline: "N overdue", else "N due soon", else "You're all caught up".
- The first overdue item is the block with the main button; other buttons are
  quiet. Automatic goals have no button.
- A goal due soon with nothing left to log reads "Everything is logged" and has
  no button.

## Text version

- These four tools also return a short plain-text answer: headline, figures, one
  line per goal, missing periods by name, end date. At most about 25 lines, plain
  characters, no colour, readable in a narrow window.
- Today a result is only JSON text. These four will carry the readable text
  first, then the same JSON text, so an assistant that reads only text keeps the
  goal ids and logging instructions. The data also goes in `structuredContent`,
  which cards already read before text, so a card opened before the release keeps
  working.
- **Checked on 2026-12-23, Claude Code 2.1.355 in a terminal:** collapsed, a call
  shows one line ("Called demo"). Expanded, it shows only the structured part as
  JSON, and that is also all Claude receives; both text parts are dropped. So the
  text also goes in as that data's first field, `text` (goal health already has a
  `summary`). Claude rewords it in its reply; that is accepted.
- Claude Code in the desktop app shows the cards, so it needs nothing extra.

## Data to add

- Goal health, per goal: start and due dates, the period counts, runs of periods
  by state, and the latest reading for automatic goals. The windows are already
  computed in `sharedGoalStatus` and then dropped; carry them out from there
  rather than compute them again.
- Goal detail: every period with key, label, dates, state and whether it can be
  logged. The existing `windows` list of readings stays as it is.
- Goal list: status and grade, from the same goal health data.
- What's next: a group per action. Existing fields stay.
- Changes only add fields. Team tools and the website read the same functions
  and must show the same results as before.

## Errors and edge cases

- No goals: the message shown today.
- No tracker, setup needed, waiting for approval: no boxes; the row says which.
- If snapshots can't be read, automatic goals show "Measured automatically" and
  the card still loads.
- Results stay under the 150,000 character limit, all copies counted; runs, not every period, go in
  goal health for that reason.

## Checking it

- Tests first for: counts adding up, optional periods never missing, settled
  periods logged, current period not missing, delegated goals with no button,
  mixed cadences, missing dates, past due date, a goal that ends mid-year, an
  exceeding goal with missing periods, and the text version.
- Sample data for each card: on track, behind, delegated, automatic, no tracker,
  ended. Viewed at 340px and 640px, light and dark.
- After release: the four cards in the desktop app and the text in a terminal.

## Left to the builder

File layout, field names, exact spacing, and whether the bar and boxes are one
component. Build order: data, timeline and single goal, the other two, text.
