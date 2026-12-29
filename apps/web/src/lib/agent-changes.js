/**
 * The agent saved something. Whoever holds data it may have changed listens
 * and loads it again, so the page behind the answer is never out of date.
 * Several changes in a row (a card's buttons) make one reload.
 */

const EVENT = "agent:data-changed";
const SETTLE_MS = 300;
let timer = null;

export function announceAgentChange() {
  if (typeof window === "undefined") return;
  clearTimeout(timer);
  timer = setTimeout(() => window.dispatchEvent(new Event(EVENT)), SETTLE_MS);
}

/** Returns a remover. */
export function onAgentChange(reload) {
  if (typeof window === "undefined") return () => {};
  const run = () => void reload();
  window.addEventListener(EVENT, run);
  return () => window.removeEventListener(EVENT, run);
}

/** SWR keys that hold the app's own data; provider data (Jira, GitLab, GitHub, Jenkins) isn't the agent's to change. */
const OWN = /^(\/agent\/fill|\/completion-plan|\/assigned-goals|\/github-links|\/goal-claims|evidence-files|goal-evidence-manifest|my-manager-notes|\/notifications|\/manager)/;

export const isAgentData = (key) => OWN.test(String((Array.isArray(key) ? key[0] : key) ?? "").replace(/^\/api\/v1/, ""));
