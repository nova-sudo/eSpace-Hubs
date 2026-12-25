/**
 * "Hide these steps", per person and in this browser only: the steps themselves
 * are worked out from real data (first-steps.js). Pure data layer: no React.
 */

const KEY = "espace-first-steps-hidden";
const CHANGE = "first-steps-hidden:change";

export function getHiddenFor() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** One person per browser is remembered; someone else signing in sees their own steps. */
export function hideFirstSteps(userId) {
  try {
    localStorage.setItem(KEY, userId);
  } catch {
    return; // A private window can't keep it.
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function subscribeHiddenFor(listener) {
  const onStorage = (e) => {
    if (e.key === null || e.key === KEY) listener();
  };
  window.addEventListener(CHANGE, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener("storage", onStorage);
  };
}
