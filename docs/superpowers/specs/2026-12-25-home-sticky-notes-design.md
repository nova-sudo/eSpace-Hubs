# Answers become sticky notes on Home

Date: 2026-12-25 · Status: approved in chat

Builds on [the page is the agent's playground](2026-12-24-page-as-playground-design.md).
Everything there still holds unless this document says otherwise. Home of the dev
hub only; the other pages keep the dock as it is.

## Intent

The dock holds the answer, so it covers the page while you work on what the answer
is about. Tucking it away frees the page but hides the answer. A note does both:
the question and its reply stand together beside your goals, and stay there.

It fails if notes cover what you are working on, if you can't tell which note the
page is showing, or if something that needs you is buried in a pile.

Not goals: dragging notes, editing or colouring them, keeping them after the tab
closes, notes on other pages.

## Approaches

1. **Notes down both sides (picked).** The answers stay in sight and the middle
   stays free. It takes room from the middle on narrow windows.
2. A chat log, your messages on one side and the agent's on the other. Familiar,
   but it splits a question from its reply. Turned down in chat.
3. The tucked bar we have now. Least work, but the answer is hidden behind
   "Show answer".

## What the person sees

One note is one question with its reply under it.

```
 ┌ note 1 ┐                                   ┌ note 4 ┐
 └────────┘   ┌ what the picked note is ┐     └────────┘
 ┌ note 2 ┐   │ about: goal, card, chart │     ┌ note 5 ┐
 └────────┘   └──────────────────────────┘     └────────┘
 ┌ note 3 ┐     the other goals, in a row
 └────────┘          [ logo · Ask … ]
```

- **Order:** the left side fills first, top to bottom, then the right side, top to
  bottom. A side holds as many as fit without overlapping, about three.
- **When both are full:** the right side keeps the newest. The older ones move to
  the left side and overlap there like a pile, oldest at the back. Pointing at one,
  or reaching it with the keyboard, lifts it to the front.
- **Asking:** the question becomes a note at the dock straight away and flies to its
  place with the logo's motion. The reply is written into it there.
- **The dock** is then only the input and its buttons. It no longer shows the
  exchange or "Earlier", because the notes are both.
- **Picking a note** brings its goals and pieces back to the middle, as picking from
  "Earlier" does today. The picked note is outlined. A new question picks its own.
- **A long reply** shows its first lines. The picked note grows to show all of it, up
  to 40% of the window, then scrolls.
- **Colours** are the five tints in turn. They mean nothing; states are in words.
- **Closing:** each note has a small close button. "Clear notes" in the dock starts
  the conversation over, as "Start over" does today. Closing a note only takes it
  off the page: the agent still remembers what was said.
- **Put it back** and Esc give the plain map back. The notes stay, none picked.

### When a note needs you

- Yes or no, choices, a failed answer and "Try again" are in the note itself.
- A note that waits for you is always the picked one, in front and in full, and it
  can't be closed until you answer or ask something else.
- A suggested date keeps its Keep and Undo in the dock, where they are now.

### Room

- The middle takes the width that is left and centres in it. With one to three notes
  only the left side is used; the middle slides over once, when the right side starts.
- **The goals map needs 1100px.** When an answer is only words, or nothing is picked,
  the map is in the middle. A side is used only if the map still fits beside it: at
  1440px the notes then all stand on the left, and from about 1650px on both sides.
- **Under 1200px wide**, on phones, and where the map leaves no room for a side, the
  notes are one strip at the top: the picked note in full, up to 30% of the window,
  and a button with how many there are, which opens the list in place.
- While there are notes the logo stands in the dock, which stays open. Using the page
  tucks it into the small bar, as now.
- With no notes, Home is exactly as it is now, logo in the centre.

## How it works

- **A note is a turn.** `conversation.js` already keeps each question with its reply,
  what it arranged and its state, in the tab only. Nothing new is stored, except
  which notes were closed, kept beside it in the tab.
- **Where notes stand** is a pure function beside `layoutArrangement`: number of
  notes, their heights, the picked one and the window in; a place for each note and
  the space left for the middle out.
- `layoutArrangement` gets that space in place of the full width.
- **Picking** uses `replayTurn`, as the history list does. A date suggested in an old
  answer isn't offered again.
- The shell draws the notes, since `goals-flow` may not import `agent`. Home says it
  has room for them the way it says it can rearrange.
- Notes fly out of the logo with `lib/fly-out.js` and slide the way the goal cards on
  Home do. No new endpoint, tool or stored data; the agent's
  guide doesn't change.

## Accessibility and motion

- The notes are a list called "Your questions", in the order asked. Each one is a
  button that says whether it is picked; the buttons inside it are reachable on
  their own.
- Focus stays in the input when a note flies off. The reply is announced once.
- With reduced motion notes appear in place.

## Checks

- Unit tests for the places: 0, 1, 3, 4, 6, 7 and 20 notes; a short window; under
  1200px; the picked note in a pile.
- Asking while an answer is still coming, closing the picked note, a yes or no, a
  failed answer, a voice question, coming back to Home from another page.
- In a browser at 1440, 1200, 1000 and 390 wide, light and dark. A card's half-filled
  form must survive a new note arriving.

## Left to the builder

Note size, exact widths, timings and how far a pile overlaps.
