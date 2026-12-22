/**
 * Production wiring of `McpAgents` to the app's own AI agents. Kept apart
 * from agents.ts so tests never load the AI stack.
 */

import { ANALYSIS, createDefaultClassifier } from "../ai/classifier/index.js";
import {
  assertDocumentEgressAllowed,
  runComposeWidget,
  runPrGrade,
  runTierGrade,
  toExtractHttpError,
} from "../ai/controller.js";
import { extractDocumentLazily } from "../ai/extract/lazy.js";
import { logger } from "../../lib/logger.js";
import { aiUnconfigured } from "../ai/unconfigured.js";
import type { ClassifyOutcome, McpAgents } from "./agents.js";

/** Longest a classification run may take before it is cut off. */
const CLASSIFY_TIMEOUT_MS = 90_000;

export const appMcpAgents: McpAgents = {
  async classify(goals) {
    let classifier;
    try {
      classifier = createDefaultClassifier();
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

  async compose(owner, input) {
    // Same data-residency rule as the website: document text leaves for the
    // AI provider only when the user's engagement allows it.
    if (input.documentText) await assertDocumentEgressAllowed(owner.userId);
    // Streamed upstream (no idle timeout on a long plan) with the larger
    // budget. The 30s proxy wall is in front of MCP calls too; what lets this
    // outlast it is the endpoint's SSE keep-alive (MCP_KEEP_ALIVE_MS).
    const r = await runComposeWidget(
      owner,
      {
        goalId: input.goalId,
        goalTitle: input.goalTitle,
        description: input.description,
        ...(input.documentText ? { attachment: { text: input.documentText } } : {}),
      },
      { streaming: true, onDelta: () => undefined },
    );
    return { spec: r.spec, seeded: r.seeded, unrepresented: r.unrepresented };
  },

  async readDocument({ bytes, filename }) {
    try {
      const { text, truncated, warnings } = await extractDocumentLazily(bytes, filename, "");
      return { text, truncated, warnings };
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err), bytes: bytes.length }, "[mcp] plan document not read");
      throw toExtractHttpError(err);
    }
  },

  async gradeTier(input) {
    const r = await runTierGrade(input);
    return { verdict: r.verdict, model: r.model ?? null };
  },

  async gradePr(pr, rubric) {
    const r = await runPrGrade(pr, rubric);
    return { verdict: r.verdict, model: r.model ?? null };
  },
};
