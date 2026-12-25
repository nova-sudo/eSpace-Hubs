/** Which facts go in the document, from the person's section switches. Pure. */
export function applySections({ include = {}, narrative, starred, goalReadings, untracked, ...rest }) {
  const goals = include.goals !== false;
  return {
    ...rest,
    summary: include.narrative === false ? null : (narrative ?? null),
    starred: include.starred === false ? [] : (starred ?? []),
    goalReadings: goals ? (goalReadings ?? []) : [],
    untracked: goals ? (untracked ?? []) : [],
  };
}
