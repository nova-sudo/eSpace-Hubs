/**
 * Week notes being written and not saved yet, by week. Kept outside the page
 * so choosing another week, or another page, doesn't lose the text. In memory
 * only: a reload or signing out clears it.
 */

let drafts = Object.freeze({});
const listeners = new Set();

function set(next) {
  drafts = Object.freeze(next);
  for (const cb of listeners) cb();
}

export const getNoteDrafts = () => drafts;

export function subscribeNoteDrafts(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function setNoteDraft(week, text) {
  set({ ...drafts, [week]: text });
}

export function dropNoteDraft(week) {
  if (!(week in drafts)) return;
  const { [week]: _gone, ...rest } = drafts;
  set(rest);
}

/** Weeks whose draft says something else than their saved note, newest first. */
export function unsavedNoteWeeks(snapshots, all = drafts) {
  return (snapshots || []).filter((s) => s.week in all && all[s.week].trim() !== (s.note || "").trim()).map((s) => s.week);
}

if (typeof window !== "undefined") {
  window.addEventListener("auth:user-storage-cleared", () => set({}));
}
