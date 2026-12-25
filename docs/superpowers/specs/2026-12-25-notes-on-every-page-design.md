# Sticky notes and generated pieces on every page

Date: 2026-12-25 · Status: approved in chat, from a before and after mock

Extends [sticky notes on Home](2026-12-25-home-sticky-notes-design.md) to the other
pages. Everything there still holds unless this document says otherwise.

## Intent

On Home a question and its reply stand beside your goals, and what the agent made
stands on the page. On every other page the reply sits in the dock, the page behind
it is blurred, and a chart or card covers the page completely. The same agent should
behave the same way everywhere, and the page you asked about should stay usable.

It fails if notes squeeze a page until it is hard to use, if the page jumps while you
work on it, or if something you typed into a card is lost.

Not goals: rearranging what is inside Evidence, Snapshots or a goal's page. That comes
per page, later. The manager's home stays a conversation.

## Approaches

1. **The page makes room (picked).** Notes stand at the sides, the page's column moves
   over, and what the agent made stands on top of the page's own content. Nothing is
   covered or blurred. The page gets narrower while notes are open.
2. Notes float over the page's edges. The page keeps its width, but its first column
   is covered on anything under about 1700px.
3. Keep the layer, and only move the reply into a note. Least work, but a chart still
   hides the page you asked about.

## What the person sees

```
 ┌ note 1 ┐  ┌ what the agent made: chart, card, goal ┐
 └────────┘  └────────────────────────────────────────┘
 ┌ note 2 ┐  Evidence
 └────────┘  ┌ the page itself, live and scrollable   ┐
             └────────────────────────────────────────┘
                     [ logo · Ask … ]
```

- **Notes** are the ones from Home: left side first, then right, then a pile. The right
  side is used only where the page keeps at least 900px.
- **What the agent made** stands above the page's own title, full width of the column,
  and pushes the page down. Put it back or Esc removes it.
  The page scrolls to a new piece that would start out of sight, as Home does.
- **The page** is never blurred or locked. The blur behind the open dock goes as well.
- **Plan** keeps folding its timeline. Only pieces the timeline can't show, such as a
  chart, stand above it.
- **Choices and yes or no** are on the note.
- **Moving to another page:** your notes come along, put away as a slim "3 notes" tab
  on the left edge, in the page's own margin, so a new page opens at its full width and
  nothing is covered. Under 640px there is no such margin, so it is a pill beside the
  logo. Pressing it, or asking something, brings them out with none picked, and the
  message box stays folded. Pressing a note shows its pieces on this page. An answer
  that is still coming, or waits for you, is not put away.
- **Under 1200px and on phones:** the strip on top, as on Home, with the pieces under it.
- **On a phone the message box folds into its bar by itself** once the answer is in,
  unless you are writing the next question. It would cover the page again otherwise.
- **Keyboard:** the first Tab stop of every page with the agent, Home included, is a
  "Go to the message box" link, seen only while focused. `/` still does the same.

## How it works

- `PageContainer` is the one wrapper these pages share. It takes the notes' room as
  side padding, and gives the notes and the agent's pieces a place above its children.
- The shell draws both into that place, with the component and the layout function Home
  already uses. Being first in the page is also what puts them first for the keyboard.
- `agent-layer.jsx` and the blur go away. Only a page without a `PageContainer` (a review
  packet, Home before there are goals) still shows an answer and its pieces in the dock.
- Card frames keep their place in the tree when notes come and go, so typed text stays.
- No new endpoint, tool or stored data.

## Added while building

- "Put away" under the notes, so a page can have its full width back without clearing them.
- Put it back returns the page to where it was read, if a new piece had scrolled it.

## Checks

- Plan, Evidence, Snapshots, Overview, a goal's page, Settings and a manager page at
  1440, 1200, 1000 and 390 wide, light and dark.
- A half-filled check-in card while notes arrive and the window changes size.
- Plan's editor with unsaved edits; Evidence's document builder; a page that is loading.
- Keyboard: notes, then pieces, then the page, in that order.

## Left to the builder

Exact widths and timings, and pages whose tables need their own narrow layout.
