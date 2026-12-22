/**
 * One question before leaving a page with unsaved work.
 *
 * The App Router can't stop a navigation, so code that navigates (search,
 * shortcuts, the bell, the hub switcher, signing out) goes through
 * `leaveThen`. With no guard set it just navigates. Links, the back button
 * and closing the tab are caught by the page's own `useLeaveGuard`.
 */

let guard = null;

/** `ask(go)` decides whether and when to call `go`. Returns a remover. */
export function setLeaveGuard(ask) {
  guard = ask;
  return () => {
    if (guard === ask) guard = null;
  };
}

/** `onAsk` runs only when the user is about to be asked: close an open menu there. */
export function leaveThen(go, onAsk) {
  if (!guard) {
    go();
    return;
  }
  onAsk?.();
  guard(go);
}
