# Sticky notes and generated pieces on every page

Date: 2026-12-25 · Status: waiting for approval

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
- **Moving to another page:** your notes come along, put away as one small "3 notes"
  button at the left edge, so a new page opens at its full width. Pressing it, or
  asking something, brings them out. Pressing a note shows its pieces on this page.
- **Under 1200px and on phones:** the strip on top, as on Home, with the pieces under it.

## How it works

- `PageContainer` is the one wrapper these pages share. It takes the notes' room as
  side padding, and gives the agent's pieces their place above its children.
- The shell mounts the notes for every page that isn't Home, with the renderer Home
  already uses, so there is one notes component and one layout function.
- `agent-layer.jsx` and the pieces inside the dock on phones go away. "Earlier" stays
  only on the manager's home.
- Card frames keep their place in the tree when notes come and go, so typed text stays.
- No new endpoint, tool or stored data.

## Checks

- Plan, Evidence, Snapshots, Overview, a goal's page, Settings and a manager page at
  1440, 1200, 1000 and 390 wide, light and dark.
- A half-filled check-in card while notes arrive and the window changes size.
- Plan's editor with unsaved edits; Evidence's document builder; a page that is loading.
- Keyboard: notes, then pieces, then the page, in that order.

## Left to the builder

Exact widths and timings, and pages whose tables need their own narrow layout.
