/** The flat list of analysis events as one block per goal, plus the run's numbers. */

import { ANALYSIS } from "./ai/analysis-events.js";

export function foldEvents(events) {
  let totalGoals = 0;
  let startedAt = null;
  const blocks = new Map();

  for (const { type, payload } of events) {
    if (type === ANALYSIS.START) {
      totalGoals = payload?.totalGoals || totalGoals;
      // The browser's own start, not the server's that follows it: the clock runs here.
      startedAt ??= payload?.startedAt ?? null;
    } else if (type === ANALYSIS.GOAL_STARTED) {
      // A proposal still waiting from before this run is not part of it.
      if (payload.waiting) continue;
      blocks.set(payload.goalId, {
        goalId: payload.goalId,
        title: payload.title,
        parentL1: payload.parentL1,
        reasoning: "",
        state: "reading",
        spec: null,
        error: null,
      });
    } else {
      const block = blocks.get(payload?.goalId);
      if (!block) continue;
      if (type === ANALYSIS.GOAL_REASONING) {
        block.reasoning += payload.chunk || "";
        block.state = "reasoning";
      } else if (type === ANALYSIS.GOAL_CLASSIFIED) {
        block.state = "classified";
        block.spec = payload.spec;
      } else if (type === ANALYSIS.GOAL_FAILED) {
        block.state = "failed";
        block.error = payload.error;
      }
    }
  }

  const goalBlocks = [...blocks.values()];
  const count = (state) => goalBlocks.filter((b) => b.state === state).length;
  return { summary: { totalGoals, classified: count("classified"), failed: count("failed") }, goalBlocks, startedAt };
}

/** Whole seconds since the run began; 0 before it did. */
export const secondsSince = (startedAt, now) => (startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0);
