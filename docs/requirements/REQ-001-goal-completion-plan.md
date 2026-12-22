# REQ-001 · Goal Completion Plan page

<!--
Client requirement to frontend tasks · template v1.0
First feature of the solo trial (development plan, week 22).
Drafted with Claude from the conversation of 22 Dec 2026. No code existed for this feature when it was written.
-->

## 0. Source and driver

- Client / contact: Abdelrahman Noaman, product owner of eSpace Hubs
- Captured by · date: Abdelrahman, with Claude · 22 Dec 2026
- Channel: chat
- Exact words:
  > "we already have a tool that helps you create a goal achieement plan, we need a UI page for it and a way to create a plan from the app it self."
- Business driver (the result they want, not the feature): people who don't use a chat assistant can see what is left to reach the tier they want, and act on it. Proposed by Claude and not corrected.
- How we will know (scale · how measured · target): share of people with goals who have a saved plan · `guided_progress` rows with an active plan ÷ people with goals · target to agree. No baseline yet.
- If we do nothing: plans stay limited to people who connect an AI assistant.

## 1. Clarify

| # | What is unclear | Question asked | Answer | Status |
| --- | --- | --- | --- | --- |
| 1 | How are the actions drafted? | Fixed rules, or AI? | Fixed rules, the same ones the chat uses | answered |
| 2 | "a UI page": where? | A page of its own beside Goals? | Yes, "Plan" in the main menu | answered |
| 3 | Is it the same plan as in the chat? | One shared plan, or two? | One shared plan | answered |
| 4 | Who can see a plan? | Only its owner, or the manager too? | Only its owner for now | answered |
| 5 | What happens to a saved plan while it is being changed? | Does it go back to a draft? | No. It stays active until the changes are saved | answered |

Assumptions (each is a risk until confirmed):

| # | Assumption | Who confirms | By when |
| --- | --- | --- | --- |
| A1 | The page appears wherever the Goals page does (Dev and QA hubs) | Abdelrahman, confirmed 22 Dec 2026 | Done |
| A2 | One plan per person. A new year replaces it and nothing is archived | Abdelrahman, confirmed 22 Dec 2026 | Done |
| A3 | The plan never changes a grade | Abdelrahman, confirmed 22 Dec 2026 | Done |

## 2. Classify

- Type: [x] new feature  [ ] change  [ ] defect  [ ] non-functional
- Surface: [x] page  [ ] component  [x] multi-step flow  [x] global (one new menu item)
- Roles affected, and who must not have access: anyone with goals, own plan only. Managers and admins must not read someone else's plan.
- Priority: client says first trial feature, done by about 28 Dec · team says the same
- Out of scope: AI-written actions, a manager view, reminders and emails, past plans, showing the plan on the Goals page or in a review packet, any change to the chat card's look

### Approach

| Option | Trade-off | Decision |
| --- | --- | --- |
| Move the plan rules into one shared API service used by the chat and the page | Touches working chat code, but there is one set of rules | Chosen |
| Copy the rules into the web app | Quick, but the two drift apart | Rejected |
| Let the page call the chat tools | Needs an assistant token for a signed-in user | Rejected |

## 3. Decompose

| Module | Single responsibility | New or existing | Depends on | Owner |
| --- | --- | --- | --- | --- |
| Plan service (API) | Read, draft, save and tick a plan by one set of rules | existing rules, moved out of the chat module | – | Abdelrahman |
| Plan routes (API) | Offer the service to a signed-in user | new | Plan service | Abdelrahman |
| Plan page shell (web) | Load the plan and pick the right view | new | Plan routes | Abdelrahman |
| Plan editor (web) | Choose targets and edit actions | new | Plan page shell | Abdelrahman |
| Plan checklist (web) | Work through the saved plan | new | Plan page shell | Abdelrahman |

Data and contracts:

| Source (API, file, service) | What we assume about it | If that is wrong |
| --- | --- | --- |
| `guided_progress.plan` | One plan per person, shared with the chat; no new collection needed | Stop and rethink storage before building |
| `saveGuided` | It overwrites the plan and does not notice another save | True today. The page needs a version check, or a tab can undo the chat's changes |
| `draft_completion_plan` | It stores the draft over the current plan and marks it as a draft | True today. The page drafts without storing anything |
| Tracker tiers | A goal with no written tiers has nothing to aim for | List the goal and say it needs a tracker with levels |
| Goal tree | Goals can be deleted or replaced after planning | Hide those goals from the plan, as the chat does |
| Saved hub settings | A new menu item may be missing for hubs with stored settings | Checked 22 Dec 2026: stored settings are merged over the defaults, so it shows |

## 4. Tasks

### REQ-001.1 · Offer the plan to the web app

- Module: Plan service and plan routes
- Type: data
- What it does (not how): lets a signed-in user read, draft, save and tick their own plan, by the same rules as the chat
- States:
  - [x] default
  - [x] empty: no plan, or no goals
  - ~~loading~~ (web tasks)
  - [x] error
  - [x] invalid input
  - [x] forbidden
  - [x] out of date (old tab, changed by someone else)
  - [x] partial or fallback data: a goal without tiers, a deleted goal
  - ~~small screen~~ (web tasks)
- Inputs and API contract: read returns the status, version, goals with actions, and the goals that can aim higher. Draft takes goals and tiers and stores nothing. Save takes the whole plan and the version it was based on. Tick takes one action.
- Limits and what happens beyond them: 50 goals, 20 actions a goal, 300 characters a title. Beyond them the save is refused, with the reason.
- Acceptance criteria:
  - Given a plan saved in the chat, when the page reads it, then goals, tiers, actions, dates and ticks are the same
  - Given no goals, when read, then the answer is an empty plan, not an error
  - Given a saved plan, when a new draft is requested, then the stored plan does not change
  - Given an action already done, when a plan that keeps it is saved, then it stays done with its original date
  - Given a plan changed elsewhere since it was read, when saved, then the save is refused as out of date and nothing is overwritten
  - Given a goal that isn't the user's, when saved, then the save is refused
  - Given a tier the goal can't aim for, when drafted, then the request is refused with a reason
  - Given no session, when any of these is called, then it is refused
  - Given the chat tools, when their existing tests run, then they all pass unchanged
- Non-functional exceptions to the project standard: none. Saves are written to the audit log, as today.
- Depends on: –
- Design (link · version date): –
- Estimate, including the items below: 5 points
- Done when: [x] tests  [ ] accessibility check (not applicable)  [ ] analytics (not applicable)  [x] docs  [ ] reviewed

### REQ-001.2 · Open the Plan page

- Module: Plan page shell
- Type: UI
- What it does (not how): adds "Plan" to the menu and shows the right view for where the user stands
- States:
  - [x] default
  - [x] empty: no goals, no trackers with levels, everything at the top tier
  - [x] loading
  - [x] error
  - ~~invalid input~~ (no input here)
  - [x] forbidden: hubs without the Goals page
  - [x] out of date: refreshed when the tab is opened again
  - [x] partial or fallback data: a draft left in the chat
  - [x] small screen
- Inputs and API contract: the read from REQ-001.1
- Limits and what happens beyond them: up to 50 goals, one page, no paging
- Acceptance criteria:
  - Given a saved plan, when the page opens, then the checklist shows
  - Given no plan, when it opens, then choosing targets shows
  - Given an unsaved draft from the chat, when it opens, then the user can carry on from it
  - Given no goals, when it opens, then it says so and links to adding goals
  - Given goals without written levels, when it opens, then each one is named with a link to set up its tracker
  - Given every goal at its top tier, when it opens, then it says there is nothing left to aim for
  - Given the read fails, when it opens, then an error with "Try again" shows, never an empty plan
  - Given a hub without Goals, when its Plan address is opened, then the user goes to that hub's home
  - Given a phone, when the page opens, then nothing scrolls sideways
- Non-functional exceptions to the project standard: none
- Depends on: REQ-001.1
- Design (link · version date): `docs/design-system-v2.md` · sketch agreed 22 Dec 2026
- Estimate, including the items below: 3 points
- Done when: [x] tests  [ ] accessibility check  [ ] analytics (not applicable)  [x] docs  [ ] reviewed

### REQ-001.3 · Create and change a plan

- Module: Plan editor
- Type: UI
- What it does (not how): the user picks a tier for each goal, gets drafted actions, edits them and saves
- States:
  - [x] default
  - [x] empty: every goal left out, or every action removed
  - [x] loading: drafting and saving
  - [x] error
  - [x] invalid input: blank or too-long title
  - ~~forbidden~~ (covered by REQ-001.2)
  - [x] out of date
  - [x] partial or fallback data: some goals can't be planned
  - [x] small screen
- Inputs and API contract: draft and save from REQ-001.1
- Limits and what happens beyond them: 20 actions a goal and 300 characters a title. "Add an action" is turned off at 20, with the reason shown.
- Acceptance criteria:
  - Given goals that can aim higher, when choosing, then each shows its current tier, the tiers above it, what the chosen tier takes, and "Leave out"
  - Given at least one goal chosen, when "Draft my plan" is pressed, then dated actions show for each
  - Given drafted actions, when edited, then the user can rename, re-date, add and remove them
  - Given a blank title, when saving, then the field is marked and nothing is saved
  - Given a date in the past, when set, then a note says it is already late and saving still works
  - Given no actions left, when on this view, then "Save" is turned off with the reason
  - Given a saved plan being changed, when the user leaves without saving, then the saved plan is unchanged
  - Given unsaved changes, when the user leaves, then they are asked first
  - Given a goal whose tier is unchanged, when redrafted, then its actions and ticks are kept
  - Given a plan changed elsewhere, when saving, then a message says so, offers the latest version, and keeps what was typed on screen
  - Given a save that fails, when it returns, then the edits are still there and can be saved again
- Non-functional exceptions to the project standard: none
- Depends on: REQ-001.1, REQ-001.2
- Design (link · version date): sketch agreed 22 Dec 2026
- Estimate, including the items below: 5 points
- Done when: [x] tests  [ ] accessibility check  [ ] analytics (not applicable)  [x] docs  [ ] reviewed

### REQ-001.4 · Work through the plan

- Module: Plan checklist
- Type: UI
- What it does (not how): shows what is late, due this week, later and done, and lets the user tick actions
- States:
  - [x] default
  - [x] empty: everything done
  - ~~loading~~ (covered by REQ-001.2)
  - [x] error: a tick that doesn't save
  - ~~invalid input~~ (no input here)
  - ~~forbidden~~ (covered by REQ-001.2)
  - [x] out of date: the action was removed elsewhere
  - [x] partial or fallback data: an action without a date
  - [x] small screen
- Inputs and API contract: read and tick from REQ-001.1
- Limits and what happens beyond them: up to 1,000 actions in theory. Finished ones are folded away.
- Acceptance criteria:
  - Given a saved plan, when it shows, then actions are grouped as late, this week, later, no date and done, soonest first, each with its goal and date
  - Given an action due today, when shown, then it is in this week, not late
  - Given an action is ticked, when saved, then the count changes and the chat shows it done too
  - Given a done action is unticked, when saved, then it returns to its group
  - Given a tick that fails to save, when it returns, then the box goes back and a message says why
  - Given an action removed elsewhere, when ticked, then a message says so and the plan reloads
  - Given every action done, when it shows, then it says the plan is finished and that this does not change any grade
  - Given a keyboard only, when moving through the list, then every tick can be reached and changed
- Non-functional exceptions to the project standard: none
- Depends on: REQ-001.1, REQ-001.2
- Design (link · version date): sketch agreed 22 Dec 2026
- Estimate, including the items below: 3 points
- Done when: [x] tests  [ ] accessibility check  [ ] analytics (not applicable)  [x] docs  [ ] reviewed

## 5. Traceability

| Clause of the request | Module | Task | Criterion | Test |
| --- | --- | --- | --- | --- |
| "we already have a tool" | Plan service | .1 | Same plan in the chat and the page | API |
| "a UI page for it" | Page shell, checklist | .2, .4 | The checklist shows a saved plan | Web, in the browser |
| "a way to create a plan from the app" | Plan editor | .3 | Draft, edit and save | Web, in the browser |

Every clause has a task. Every task has a clause.

## 6. Ready to start

- [x] Every open question is answered or listed as an assumption
- [x] Every state is ticked with a criterion or struck out
- [x] Every task is 5 points or less
- [x] Client confirmed scope (name · date): Abdelrahman agreed the design in chat · 22 Dec 2026
- [ ] Tech lead reviewed (name · date):

## 7. Change log (after sprint start)

| Date | What was added | Kind | Bottleneck (1-9) | Where it went |
| --- | --- | --- | --- | --- |
| 22 Dec 2026 | REQ-001.1: reading the plan must also name the goals that can't be planned, and why. REQ-001.2 needs it, but the contract left it out | missing requirement | 4 | this ticket |
| 22 Dec 2026 | REQ-001.1: ticking an action must return the plan's new version, or the next save from the same tab is refused as out of date | missing requirement | 4 | this ticket |
| 22 Dec 2026 | REQ-001.1: a date that doesn't exist, such as 31 February, must be refused. Only the length limits were written down | missing requirement | 1 | this ticket |
| 22 Dec 2026 | REQ-001.2: a fifth menu item collided with the header buttons at 1024px. Only the phone width was written down | missing requirement | 4 | this ticket |
| 22 Dec 2026 | REQ-001.2: when a refresh fails with a plan already on screen, keep the plan and say it may be out of date. Only a failed first load was written down | missing requirement | 1 | this ticket |
| 22 Dec 2026 | REQ-001.2: the admin pages list pages and logged actions by name, so the Plan page and saving a plan each need one | missing requirement | 4 | this ticket |
| 22 Dec 2026 | REQ-001.3: asking before leaving also covers the hub switcher, search, shortcuts, the bell and signing out. They are shared code, and the hub menu had to close first | missing requirement | 4 | this ticket |
| 22 Dec 2026 | REQ-001.3: when a plan changed elsewhere, the user also needs a way to save what they typed. Only loading the latest version was written down | missing requirement | 1 | this ticket |
| 22 Dec 2026 | REQ-001.3: a goal whose actions were all removed is left out of the save, and the page says so. Only an empty plan was written down | missing requirement | 1 | this ticket |
| 22 Dec 2026 | REQ-001.3: a planned goal that has already reached its tier isn't in the read's list of goals to aim higher, so the editor must keep it itself | missing requirement | 4 | this ticket |
| 23 Dec 2026 | REQ-001.4: "this week" was not defined. It is the app's own week, from Sunday, and it ends on Saturday so weekend dates are not lost | missing requirement | 1 | this ticket |
| 23 Dec 2026 | REQ-001.4: a ticked action moves to another group, so keyboard focus has to move to the next one. Only reaching every tick was written down | missing requirement | 9 | this ticket |
| 23 Dec 2026 | REQ-001.4: "Change plan" has to wait until ticks are saved, or the next save is refused as out of date | missing requirement | 4 | this ticket |
