/**
 * Barrel + factory for the default classifier.
 *
 * Every consumer reads only the AnalysisEvent stream, so nothing
 * downstream depends on which model produced it.
 */

import { createAnthropicClassifier } from "../anthropic.js";
import type { ClassifierPort } from "./goal-prompt.js";

export {
  ANALYSIS,
  ALL_ANALYSIS_EVENTS,
  AnalysisEvents,
  type AnalysisEvent,
} from "./events.js";
export type {
  ClassifierPort,
  ClassifyOptions,
  GoalForClassification,
} from "./goal-prompt.js";

/**
 * Build the default classifier from env. Throws when Claude has no
 * credentials — the caller catches and surfaces the missing setup.
 */
export function createDefaultClassifier(): ClassifierPort {
  const fromEnv = Number(process.env.GOAL_CLASSIFIER_CONCURRENCY);
  return createAnthropicClassifier(
    Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : 3,
  );
}
