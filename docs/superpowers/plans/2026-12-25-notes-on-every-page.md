# Notes on every page: build plan

**Goal:** the agent's notes and pieces stand on every hub page, as the approved mock shows.
**Spec:** docs/superpowers/specs/2026-12-25-notes-on-every-page-design.md
**Built:** in one session, tests first, as one commit.

## Constraints

- `goals-flow` never imports `agent`; features meet only through barrels and `lib/arrangement.js`.
- Not touched: `features/goals-flow/`, `note.jsx`, `agent-dock.jsx`, `prompt-bar.jsx`, `agent-store.js`, `conversation.js`, `.agent-note`.
- Notes: 272px a side, the page keeps 900px, strip under 1200px (`notesLayout`, `min: 900`).

## Tasks

1. **A place on the page.** `lib/arrangement.js`: `setAnswerPlace(el)`, `getAnswerPlace()`, `subscribeAnswerPlace(l)`; `getDrawsNotes()` is true while there is a place. `PageContainer` holds the place (`[data-notes-slot]`, `[data-pieces-slot]`) and takes `--notes-left/-right/-top` as padding.
   Tests (`lib/arrangement.test.js`): a place means notes; an old place going after the new one came changes nothing.
2. **The shell draws into it.** `agent-place.js`: `piecesPlace({ pieces, onPage, canRearrange, hasPlace })` → "page" | "top" | "dock" | null. `agent-page-notes.jsx` (stage, room), `TopPieces` in `agent-pieces.jsx` (scrolls to a new piece, and back). Remove `agent-layer.jsx`, `.agent-layer`, `.agent-scrim`.
3. **Put away.** `NotesTab` in `agent-notes.jsx`; `onPutAway` on `AgentNotes`. Away after every change of page unless the last turn is running or waiting (`exchangeAfterLeaving`).
4. **Phone and keyboard.** `foldsByItself({ was, status, small, drafting })`; `SkipToAgent` first in `app/[hub]/layout.jsx`.
5. **Browser check, docs, full tests, build.**

## Most likely to go wrong

- A goal's page has a fixed height and scrolls inside: pieces above it must not cut it off.
- The backfill banner pushes the header down: notes must start under the header, not at 72px.
- A card's frame reloads if its node moves: notes coming, going or turning into a strip must not touch the pieces.
- Leaving a page while an answer is still coming.
- Signing out or changing hub with something showing.
