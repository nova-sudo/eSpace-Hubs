/**
 * Drafts: objectives and goals the user just added and hasn't titled yet.
 * They live in the editor only. Pure, so the save rules can be tested.
 *
 * An item stops being a draft the moment it gets a title, and never becomes
 * one again: clearing a saved goal's title must not delete it on the server.
 */

const hasTitle = (item) => Boolean(item?.title?.trim());

/** The tree as it may be saved: without drafts (and without what is under one). */
export function withoutDrafts(l1s, draftIds) {
  if (!draftIds?.length) return l1s;
  const draft = new Set(draftIds);
  return l1s
    .filter((l1) => !draft.has(l1.id))
    .map((l1) =>
      (l1.l2s || []).some((l2) => draft.has(l2.id))
        ? { ...l1, l2s: l1.l2s.filter((l2) => !draft.has(l2.id)) }
        : l1,
    );
}

/** The ids that are still drafts in `l1s`: titled and removed ones drop out. */
export function stillDrafts(l1s, draftIds) {
  if (!draftIds?.length) return [];
  const untitled = new Set();
  for (const l1 of l1s) {
    if (!hasTitle(l1)) untitled.add(l1.id);
    for (const l2 of l1.l2s || []) if (!hasTitle(l2)) untitled.add(l2.id);
  }
  return draftIds.filter((id) => untitled.has(id));
}

/** A fresh server tree with the local drafts put back where they were. */
export function keepDrafts(serverL1s, localL1s, draftIds) {
  if (!draftIds?.length) return serverL1s;
  const draft = new Set(draftIds);
  const local = new Map(localL1s.map((l1) => [l1.id, l1]));
  const merged = serverL1s.map((l1) => {
    const drafts = (local.get(l1.id)?.l2s || []).filter((l2) => draft.has(l2.id));
    return drafts.length ? { ...l1, l2s: [...(l1.l2s || []), ...drafts] } : l1;
  });
  return [...merged, ...localL1s.filter((l1) => draft.has(l1.id))];
}
