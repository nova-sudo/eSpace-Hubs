# Bottom bar and box (version 12)

Approved as a clickable mock on 26 December 2026 ("okay, implement").

**Goal.** The page icons and the agent's box become one bar at the bottom of
the window. The box is in the exact middle and its colour says what is going
on. The logo falls from the middle of the Home map into the box and back.

## What it does

- **Bar:** bottom centre, 24px from the edge, 72px high. Four pages, two each
  side: Goals, Plan | Evidence, Snapshots for developers; Team, Approvals |
  Delegated, Goals & policies for managers (Shared goals is in the menu). Icons
  only; the name shows above on hover and focus; the current page is an ink
  circle. The name at the top leads Home, also on a phone. A page without an
  icon is marked in the menu.
- **Box:** no box on Home (the logo is in the map), 172px at rest ("Ask or
  log"), 540px while in use. A phone has only the logo at rest, and the open
  box takes the place of the icons.
- **Colours** (box only, `--spark-*`): asking and working sky, logging mint,
  getting ready lav, listening ink, your call lemon, saved mint (3 s), didn't
  work peach.
- **Above the box** while it is in use: the three kinds of message, ready-made
  asks, Put it back, Clear notes, Earlier, and what has no place on the page.
- Everything the old dock did stays: it makes way when the page is used, `/`,
  Escape, drafts, voice, Undo and Keep.
- **Your call:** one harmless change can be answered in the box; its note
  shows it in full beside it. Several changes, or one that removes something,
  are answered only in the note.
- **Manager Home:** the empty page keeps its input in the middle. Once there is
  a conversation the bar's box is its input.

## Motion

CSS transitions on registered properties of `.agent-stage`; everything in the
bar is worked out from them, so nothing can drift apart and a trip turned
round starts from where it is.

| Trip | What happens |
|---|---|
| Home to a page, about 1 s | cards fly to the logo as tiles, lines and captions go, the logo falls (130 to 650 ms), the round nest opens (250 to 610), the box widens (600 to 960), the page rises 18px |
| A page to Home | the page fades, the box closes, the logo rises, cards fly out, lines follow |
| Asking on Home | the map stays, the logo comes down, a grey seat marks its place |
| Page to page | only the page changes; the bar stands still |

Reduced motion: no trips, everything is in place at once.

## Decisions

- Pages rise as a whole instead of flying out part by part; only Home's cards,
  notes and pieces still fly.
- The page's end, the footer and anything that sticks to the bottom stay clear
  of the bar through `--bar-space`.
