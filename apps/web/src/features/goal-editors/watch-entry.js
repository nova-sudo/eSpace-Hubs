/**
 * Did the server take this entry? The inputs store appends optimistically and
 * reports nothing back, but its state says it: the optimistic row is swapped
 * for the server's (which has an id), or taken out again when the POST failed.
 *
 *   const watch = watchAppend(io, goalId, () => append(value, note, ts));
 *   const { ok } = await watch.done;
 *
 * `io` is `{ read(goalId) → entries, subscribe(cb) → unsubscribe, failed() }`,
 * injected so this is testable without a store. A session that expired leaves
 * the row pending; the app is on its way to the sign-in page by then.
 */

const claimed = new Set();

/**
 * `done` resolves to `{ ok: true, entry }`, `{ ok: false, errors }` when the
 * value was refused before sending, `{ ok: false, error: true }` when the
 * server didn't take it, or `{ ok: false }` when the row was removed first.
 * `onLate(entry)` runs if the same value is accepted after a failure — the
 * failure toast's Retry — so a kept draft can be let go then.
 */
export function watchAppend(io, goalId, append, { onLate } = {}) {
  const known = new Set(io.read(goalId).map((e) => e.id).filter(Boolean));
  const res = append();
  if (!res || res.ok === false) {
    return { entry: null, done: Promise.resolve({ ok: false, errors: res?.errors || ["not saved"] }) };
  }
  const entry = res.entry;
  const value = JSON.stringify(entry.value);
  const accepted = (e) => e.id && e.ts === entry.ts && !known.has(e.id) && !claimed.has(e.id);

  const done = new Promise((resolve) => {
    let failed = false;
    const stop = io.subscribe(() => {
      const list = io.read(goalId);
      if (list.includes(entry)) return;
      if (failed) {
        const late = list.find((e) => accepted(e) && JSON.stringify(e.value) === value);
        if (late) {
          stop();
          onLate(late);
        }
        return;
      }
      const row = list.find(accepted);
      if (row) {
        claimed.add(row.id);
        stop();
        resolve({ ok: true, entry: row });
        return;
      }
      if (!io.failed()) {
        stop();
        resolve({ ok: false });
        return;
      }
      failed = true;
      if (!onLate) stop();
      resolve({ ok: false, error: true });
    });
  });
  return { entry, done };
}
