/**
 * Production wiring of `McpAgents` to the app's own AI agents. Kept apart
 * from agents.ts so tests never load the provider stack.
 */

import { ANALYSIS, createDefaultClassifier } from "../ai/classifier/index.js";
import { runPrGrade, runTierGrade } from "../ai/controller.js";
import { aiUnconfigured } from "../ai/unconfigured.js";
import type { ClassifyOutcome, McpAgents } from "./agents.js";

/** Longest a classification run may take before it is cut off. */
const CLASSIFY_TIMEOUT_MS = 90_000;

export const appMcpAgents: McpAgents = {
  async classify(goals) {
    let classifier;
    try {
      classifier = createDefaultClassifier({ bodyProvider: null });
    } catch (err) {
      throw aiUnconfigured(err instanceof Error ? err.message : String(err));
    }
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), CLASSIFY_TIMEOUT_MS);
    const out = new Map<string, ClassifyOutcome>();
    try {
      for await (const ev of classifier.classify(goals, { signal: abort.signal })) {
        if (ev.type === ANALYSIS.GOAL_CLASSIFIED) {
          out.set(ev.payload.goalId, {
            goalId: ev.payload.goalId,
            spec: ev.payload.spec as unknown as Record<string, unknown>,
          });
        } else if (ev.type === ANALYSIS.GOAL_FAILED) {
          out.set(ev.payload.goalId, { goalId: ev.payload.goalId, error: ev.payload.error });
        } else if (ev.type === ANALYSIS.ERROR) {
          throw new Error(ev.payload.error);
        }
      }
    } finally {
      clearTimeout(timer);
    }
    return goals.map(
      (g) => out.get(g.id) ?? { goalId: g.id, error: abort.signal.aborted ? "Timed out." : "No result." },
    );
  },

  async gradeTier(input) {
    const r = await runTierGrade({}, input);
    return { verdict: r.verdict, model: r.model ?? null };
  },

  async gradePr(pr, rubric) {
    const r = await runPrGrade({}, pr, rubric);
    return { verdict: r.verdict, model: r.model ?? null };
  },
};
