# The page is the agent's playground, Home first

Date: 2026-12-24 · Status: approved in chat

Clickable mock: [`docs/mocks/agent-playground/bring-it-here.html`](../../mocks/agent-playground/bring-it-here.html).
It shows the intent. Where the mock and this document differ, this document wins.

## Intent

When the agent has something to show today, the page splits: the chat takes the
left third and a card covers the rest. The answer is said twice, once in the
text and once in the card, and the page the person was looking at is gone.

The page itself should be where the agent works. On Home that means the goals
already on the map: the ones that matter come forward, the others step back,
and anything missing flies out of the logo and attaches to its goal.

Goals
- No split page, and no chat log on screen.
- The person never loses their place: the agent brings things to the page they
  are on and does not change the page on its own.
- A change is shown on the page before it is saved, and only a click saves it.
- Every number on one of the app's own pieces comes from the app's data, never
  from the agent's text.

Not goals: rearranging pages other than Home, the manager's home (`/manager`
stays a conversation page), dragging pieces, saving an arrangement, new data
from GitHub, GitLab or Jira.

It fails if the person can't get their page back in one step, if a suggestion
looks saved when it isn't, or if an answer covers the goals it is about.

## Approaches

1. **Bring it here (picked).** Pieces come to the current page. A link on each
   piece opens the page it lives on. Keeps the person's place, and follow-ups
   build on one page. Long pages will need care when their turn comes.
2. Take you there. The agent moves to the page where the thing lives. Full
   context, but a question costs the person their place. It survives as the link.
3. The answer replaces the page at full width. Simple, but the page is only a
   backdrop. Used on pages that can't be rearranged yet.
4. A sheet over the page, or one centred thread. Both put the agent back in a
   box of its own.

## What the person sees

### Asking

- The logo and its dock open as they do now. The dock holds, top to bottom: the
  question in small type, the agent's answer, the buttons, the input.
- Only the current exchange is shown. A history button lists earlier questions
  from this tab. Picking one shows its answer and its arrangement again, drawn
  with today's data. A suggestion in an old answer is not offered again. "Start
  over" sits in this list.
- While the agent works the logo spins and the dock names the step. The page
  does not move until there is something to show.
- A plain answer changes only the dock. An arrangement already on the page stays.
- Next to a piece the agent says one or two sentences and does not list what the
  piece shows. A longer answer scrolls: its text never takes more than 40% of the
  window's height. Cards inside the dock on small screens are not held to that.
- Reply buttons, page links, "Try again", stop, voice, and yes/no questions
  before a change all stay in the dock and work as they do now.

### Home rearranged

- **Goals in focus:** at most two. They grow in place and show the title, the
  status, where the goal stands, its target and its due date, from the same data
  as the map's cards. Pressing one opens the goal's page.
- **Other goals:** step back into one row of small cards. When they don't all
  fit, the last place says "12 more goals" and puts the map back. Objectives and
  the map's toolbar go away until the map is back.
- **Pieces:** at most three. Each flies out of the logo with the app's existing
  motion and is joined to its goal by a line when that goal is in focus.
- Two goals and no piece: side by side, so they can be compared. One goal and a
  piece: the goal on the left, the piece on the right with more room. More than
  that: goals in the left column, pieces stacked in the right one. Pieces with no
  goal in focus are centred. If it is taller than the window it scrolls, with
  room left for the dock.
- When the map is a list (under 1100px): goals in focus, then the pieces, then
  the other goals, in one column.
- Home with no goals, or with goals that failed to load, can't be rearranged and
  behaves like the other pages below.

### Going back

"Put it back", Esc, or changing page restores the map with its objective filter
and scroll position. Esc first closes an open menu or stops the microphone or a
run, as today. Coming back to Home shows the plain map; the last answer is in the
history. A reload shows the plain map too.

### Other pages, for now

The split goes away everywhere. On pages that can't be rearranged yet, pieces and
cards show in a layer over the whole page under the header, and "Put it back"
closes it. The page underneath keeps its state and scroll position. Phones keep
cards inside the dock on these pages, as today.

- Goals in focus show in the layer too, with the same card as on Home, so an
  answer works the same way from any page and from the history.
- "Phones" here means under 960px, today's limit for the split.

### While something is showing

- The dock stays open. Pressing the page does not close it, and the page is not
  blurred, so goals, cards and links can be used while Keep and Undo wait.
- The logo stands at the left end of the dock, never over the page. Pressing it
  goes to the input.
- "Put it back" is a button in the dock, beside the answer. When a suggestion
  waits, Undo and Keep take its place, and Undo leaves the piece showing.
- One Esc drops the suggestion and restores the page together. The dock stays,
  empty, and a second Esc closes it.
- With only a plain answer, the dock opens, closes and blurs the page as today.

### Follow-ups

- A new `arrange_page` replaces the goals and app pieces. Cards from earlier
  answers go too, unless the agent asks to keep them.
- An answer with only a card adds it to what is showing. Past three pieces, the
  oldest gives way.
- Two things never give way to a new answer: a card the person has clicked or
  typed in, so a half-filled form isn't lost, and, when only a card was added, a
  piece with a suggestion waiting. If that makes more than three, all stay. "Put
  it back" does clear them.

## The pieces

Step 1 has these:

| Piece | Shows | Link |
|---|---|---|
| **Plan action** | The action's title and goal, its date, and three dates from the plan with what is due on each: the current one, the suggested one if any, and the nearest others | Open in Plan |
| **Weekly trend** | The goal's saved readings for up to 8 weeks, its target, and one week marked if the agent names it | Open in Snapshots |
| **Card** | Any card or small view the agent can show today, unchanged inside | none |

Weekly trend rules
- It covers the last 8 saved weeks. If the agent marks an older week, it covers
  the 8 saved weeks around that one instead. The axis follows the calendar, so a
  week that was never saved is a gap as well.
- Values and units come from `readSide` / `readingText` in
  `features/snapshots/compare-weeks.js`. A week with no reading is a gap in the
  line, never zero.
- A running total starts again with its month or quarter. The line breaks there
  and says so, so a restart never looks like a drop.
- Fewer than two readings: the piece says how many weeks are saved and draws no
  line.

Step 2 adds a period's form filled in, and a goal's submissions and pull requests.

## Suggesting a change

In step 1 the only change shown on the page is **moving a plan action to another
date**. Every other write keeps today's yes/no question in the dock.

1. The agent names the action and the new date. The piece shows the action on the
   new date, marked "Moved from Nov 26". The app, not the agent, adds "Not saved
   yet" with **Undo** and **Keep** to the dock.
2. **Keep** reads the latest plan. If the action is still there, not done, and
   still on the date it was moved from, the app saves the whole latest plan with
   that one date changed, through `PUT /completion-plan` and its version check.
3. If the action itself changed, or the save is refused with `plan_changed`,
   nothing is saved. The piece shows the current date and the dock says "Your plan
   changed since I looked. This action is now due Dec 1."
4. If the save fails for another reason, the suggestion stays and the dock says
   it wasn't saved, with Keep to try again.
5. **Undo** and Esc both drop the suggestion. Nothing was stored, so there is nothing
   to reverse. After Keep, the only way back is to move it again.

Rules
- A date before today is refused. One after the goal's due date is allowed and
  marked "After the goal's due date".
- Only a saved, active plan can be changed. With no plan or a draft, the agent
  says so and offers to open Plan.
- One suggestion at a time. Asking for another date ("make it Dec 10") replaces
  it. Any other new `arrange_page` drops it, and the dock says "The move to Dec 3
  wasn't saved." A plain answer, or one that only adds a card, leaves it waiting.
- Typing "keep it" does not save: the agent points to the button.
- **Open in Plan** takes the suggestion along: the action is highlighted at its
  new date and Undo and Keep stay in the dock. Leaving any other way drops it
  with the same line, as a toast.
- The agent is told afterwards whether it was kept or undone.

## How it works

```
question + page + what is showing
        ↓
agent reads (existing tools) → arrange_page { focus, pieces }
        ↓ server checks every id and date
browser draws it from the app's own data → Keep → PUT /completion-plan
```

- **`arrange_page`** is a new app tool in `agent/app-tools.ts`, for the dev hub:

  ```
  focus:  up to 2 goal ids
  pieces: up to 3 of
    { kind: "plan_action",  action_id, move_to?: YYYY-MM-DD }
    { kind: "weekly_trend", goal_id, mark_week?: "W45-2026" }
  ```

  It also takes `keep_cards` (off unless set). Each call describes the goals and
  app pieces in full, so one left out goes back into the logo. At least one of the
  two lists is not empty.
- **The server checks before anything moves:** goals belong to the person, the
  action is in their active plan and not done, dates follow the rules above, a
  marked week was saved with a reading for that goal, and at most one piece has
  `move_to`. A failed check goes back to the agent as an
  error it can correct, and the page stays still. App tools have no such check
  today; it is injected like the run's other dependencies so tests need no database.
- It streams as an `ACTIVITY_SNAPSHOT` with a new activity type, `arrange`. The
  server sends the ids only. If the browser still can't find one, that piece says
  it is no longer there.
- Cards shown by other tools become pieces, after the ones from `arrange_page`,
  by the rules under Follow-ups.
- **What is showing** goes to the agent in the run's existing `context` list: goal
  ids, pieces, and a suggestion waiting for an answer.
- **The prompt** changes from "a card takes the page's place beside the
  conversation" to: prefer the page's own goals and pieces, then a ready-made
  card, then a composed view. It must never say a suggestion is saved.
- **Who owns what in the web app**
  - `lib/` holds the current arrangement and suggestion, as `agent-presence.js`
    does for the logo. It knows no features.
  - `goals-flow` rearranges Home, gives the pieces their places, and exports the
    focus card the layer uses.
  - `completion-plan` owns the plan action piece and the Keep logic; `snapshots`
    owns the trend piece. Both export through their barrels.
  - `components/shell` joins them: it maps a piece's kind to its component and
    draws it in the place the page offers, or in the layer. So no product surface
    imports another.
- **Removed:** the split layout in `agent-presence.jsx`, `agent-dock.jsx`,
  `turn.jsx` and `globals.css`, and the "Showing beside" button. `agent-stage.jsx`
  becomes the full-width layer.
- No new endpoint, collection or stored data. The conversation stays in the tab.

## Accessibility and motion

- The answer and what moved are announced once. Focus stays in the input;
  pieces come right after the goals in focus in the tab order.
- "Put it back" returns focus to the logo.
- With reduced motion, everything appears in place with no flight.
- Follows design system v2, in light and dark.

## Checks

- Pure rules, unit tested: layout for 0 to 2 goals, 0 to 3 pieces, 1 to 30 goals
  and both widths; which pieces and suggestion survive a new answer; when Keep may save;
  trend gaps and restarts.
- Agent tests with the injected model: a wrong goal, action or date moves nothing;
  `arrange_page` never writes; the plan can't be saved by the model.
- In a browser: both questions from the mock, Undo, Keep, a plan changed in
  another tab, Open in Plan with a suggestion, Esc, a phone width, and a card on a
  page that can't be rearranged.
- The in-app guides and `CLAUDE.md` describe the new behaviour.

## Order

1. **Home:** everything above. One release, because removing the split and adding
   the arrangement depend on each other.
2. **Plan:** its timeline folds around the answer
   ([design](2026-12-24-plan-page-playground-design.md)).
3. **More pieces:** a period's form, submissions and pull requests.
4. **Other pages**, one at a time: a goal's page, Evidence, Snapshots. Each
   gets a short design of its own, mainly for where pieces go on a long page.

## Left to the builder

Sizes, timings and names not given here, how the store is shaped, and how the
line between a goal and its piece is drawn.
