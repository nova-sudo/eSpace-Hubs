/**
 * What a new user has left to do before the app is useful, worked out from
 * what is really there, so nothing about it is stored except "hide this". Pure.
 */

/**
 * @param {object} o
 * @param {number} o.goals       goals under an objective
 * @param {number} o.trackers    of those, how many have a tracker
 * @param {number} o.manual      of those, how many the person logs by hand and can log now
 * @param {boolean} o.logged     anything logged by hand, ever
 * @param {boolean} o.connected  any tool connected
 * @param {number} [o.proposals] trackers waiting for a review
 * @param {string|null} [o.firstGoalId]  the goal to log first
 * @returns {Array<{ key, done, title, detail, to }>|null} null once a user is under way
 */
export function firstSteps({ goals, trackers, manual, logged, connected, proposals = 0, firstGoalId = null }) {
  const steps = [
    { key: "goals", done: goals > 0, title: "Add your goals", detail: "By hand, or from your review document", to: { goals: true } },
    {
      key: "trackers",
      done: trackers > 0,
      title: "Set up trackers",
      detail: proposals > 0 ? `${proposals} ${proposals === 1 ? "suggestion waits" : "suggestions wait"} for your review` : "Each one says how a goal is measured",
      to: proposals > 0 ? { proposals: true } : { classify: true },
    },
    { key: "tools", done: connected, title: "Connect your tools", detail: "GitHub, GitLab or Jira, to measure what they can", to: { tools: true } },
    // With every tracker measuring itself there is nothing to log.
    ...(trackers > 0 && manual === 0 && !logged
      ? []
      : [{ key: "entry", done: logged, title: "Log your first entry", detail: "One line about what you did is enough", to: { goalId: firstGoalId } }]),
  ];
  // Tools are optional: missing only those doesn't make anyone new again.
  if (steps.every((s) => s.done || s.key === "tools")) return null;
  // A step that depends on an earlier one can't be opened yet.
  const blocked = { trackers: goals === 0, entry: !firstGoalId };
  return steps.map((s) => (!s.done && blocked[s.key] ? { ...s, to: null } : s));
}
