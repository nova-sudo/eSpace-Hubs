/** Asks the shell for the agent's message box, wherever it is: folded, closed or on the page. */

const listeners = new Set();

export function subscribeMessageBox(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const goToMessageBox = () => listeners.forEach((l) => l());
