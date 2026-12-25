import test from "node:test";
import assert from "node:assert/strict";

import { dropNoteDraft, getNoteDrafts, setNoteDraft, unsavedNoteWeeks } from "./note-drafts.js";

test("a draft stays with its week until it is saved or dropped", () => {
  setNoteDraft("W50-2026", "Shipped the importer");
  setNoteDraft("W51-2026", "Off");
  assert.equal(getNoteDrafts()["W50-2026"], "Shipped the importer");
  const weeks = [{ week: "W51-2026", note: "Off" }, { week: "W50-2026", note: "" }, { week: "W49-2026", note: "x" }];
  assert.deepEqual(unsavedNoteWeeks(weeks), ["W50-2026"], "an unchanged note is not unsaved work");
  dropNoteDraft("W50-2026");
  assert.deepEqual(unsavedNoteWeeks(weeks), []);
});
