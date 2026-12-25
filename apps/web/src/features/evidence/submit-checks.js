/**
 * The short check before a packet is frozen: what is in it, what isn't, and
 * where to fix each gap. It informs and never blocks. Pure.
 */

import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { GAP } from "./reading-gap";

const MAX_NAMED = 4;
const goals = (n) => `${n} ${n === 1 ? "goal" : "goals"}`;

/**
 * @param {object} f
 * @param {string} f.summary
 * @param {{narrative: boolean, goals: boolean}} f.include
 * @param {Array}  f.rows       goal rows (`useGoalReadings`, L2 only)
 * @param {Array}  f.untracked  goals with no tracker
 * @returns {{ id, ok, text, fix?: { label, to }, goals?: { id, title }[], more?: number }[]}
 *          `fix.to`: "summary" (the Document view), "settings", "goals"
 */
export function submitChecks({ summary, include, rows = [], untracked = [] }) {
  const checks = [];
  if (!include.narrative) {
    checks.push({ id: "summary", ok: false, text: "The summary is switched off, so it isn't sent.", fix: { label: "Switch it on", to: "summary" } });
  } else {
    checks.push(
      summary?.trim()
        ? { id: "summary", ok: true, text: "Your summary is written." }
        : { id: "summary", ok: false, text: "There is no summary yet.", fix: { label: "Write it", to: "summary" } },
    );
  }
  if (!include.goals) {
    checks.push({ id: "goals", ok: false, text: "Goal readings are switched off, so no goal is sent.", fix: { label: "Switch them on", to: "summary" } });
    return checks;
  }

  const cut = rows.filter((r) => r.reading?.gap === GAP.CONNECT || r.reading?.saved);
  if (cut.length) {
    const tools = [...new Set(cut.map((r) => r.reading.missing))];
    checks.push({
      id: "tools",
      ok: false,
      text: `${goals(cut.length)} can't be measured now. Not connected: ${tools.length === 1 ? tools[0] : [...new Set(tools.flatMap((t) => t.split(/, | and | or /)))].join(", ")}.`,
      fix: { label: "Connect", to: "settings" },
    });
  } else {
    checks.push({ id: "tools", ok: true, text: "Every tool your goals read from is connected." });
  }

  const missing = rows.filter((r) => [GAP.OPEN, GAP.SETUP].includes(r.reading?.gap) || (!r.reading?.gap && r.status?.status === GOAL_STATUS.NOT_LOGGED));
  if (missing.length) {
    checks.push({
      id: "readings",
      ok: false,
      text: `${goals(missing.length)} ${missing.length === 1 ? "has" : "have"} no reading yet. Open one to fill it.`,
      goals: missing.slice(0, MAX_NAMED).map((r) => ({ id: r.goal.id, title: r.goal.title || "(untitled goal)" })),
      more: Math.max(0, missing.length - MAX_NAMED),
    });
  } else if (rows.length) {
    checks.push({ id: "readings", ok: true, text: "Every other goal has a reading." });
  }

  if (untracked.length) {
    checks.push({
      id: "trackers",
      ok: false,
      text: `${goals(untracked.length)} ${untracked.length === 1 ? "has" : "have"} no tracker. The packet lists them without a reading.`,
      fix: { label: "Set up trackers", to: "goals" },
    });
  }
  return checks;
}
