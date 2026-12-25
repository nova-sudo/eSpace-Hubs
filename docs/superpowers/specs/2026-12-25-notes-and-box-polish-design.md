# Clearer notes and message box

Date: 2026-12-25 · Status: approved in chat, from a before and after mock

Builds on [sticky notes on Home](2026-12-25-home-sticky-notes-design.md). Everything
there still holds unless this document says otherwise.

## Intent

A design review found that a note's colour, its yes or no, and the message box leave
people guessing. It fails if the box gets bigger, or if an approval covers anything
other than the call that was shown.

## Approaches to the note's colour

1. Five tints in turn (before). They mean nothing, and clash with the tints' meaning.
2. The tint is the state: every answer lavender. Clearest, but all notes look the same.
3. **Some variety (picked).** Answers take sky, mint and lavender in turn. Lemon only
   means "needs you" and peach only means "failed".

## What changes

- **Yes or no** names the plan action by its title. If two actions share a title, the
  due date and the id tell them apart. An id that isn't in the plan stays as it is. Both
  buttons are 44px: under each other in a narrow note, side by side in a wide one.
- **Clear notes** can be undone until the next question, a reload or signing out. The
  line stands where the example questions do. A suggested date doesn't come back.
- **Enter while an answer is coming** keeps the text and says so, in place of the three
  modes, until the answer is in.
- **The `/` key** is shown on the small bar, where there is a mouse.
- **Focus** on a note is a thin line in the note's own colour with a soft glow that
  hugs it. No gap, no black ring.
- **Phones:** the agent's controls are 44px. With a suggested date waiting the box folds
  to its bar, and when opened it leaves out Clear notes until the date is settled.

Nothing new is stored, and the approval id still signs the exact call.
