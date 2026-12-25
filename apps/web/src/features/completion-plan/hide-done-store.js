/**
 * Whether the plan's done actions are hidden. A choice about this screen, so it
 * stays in the browser. Every tab follows it. Pure data layer: no React.
 */

export const HIDE_DONE_KEY = "espace-plan-hide-done";
const CHANGE = "plan-hide-done:change";

export function getHideDone() {
  try {
    return localStorage.getItem(HIDE_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setHideDone(hide) {
  try {
    if (hide) localStorage.setItem(HIDE_DONE_KEY, "1");
    else localStorage.removeItem(HIDE_DONE_KEY);
  } catch {
    return; // A private window can't keep it.
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function subscribeHideDone(listener) {
  const onStorage = (e) => {
    if (e.key === null || e.key === HIDE_DONE_KEY) listener();
  };
  window.addEventListener(CHANGE, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener("storage", onStorage);
  };
}
