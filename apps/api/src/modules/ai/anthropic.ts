/**
 * Claude — the only AI provider. Every AI feature (chat, graders, compose,
 * the goal classifier, the MCP agent tools) calls it through this module,
 * using the official @anthropic-ai/sdk `/v1/messages` API.
 *
 * Config:
 *   ANTHROPIC_BACKEND   litellm (default) | bedrock | direct
 *   LITELLM_API_KEY     virtual key for the LiteLLM gateway
 *   LITELLM_BASE_URL    gateway origin (default: https://litellm.espace.ws)
 *   ANTHROPIC_API_KEY   server-side key — direct backend only
 *   ANTHROPIC_MODEL     optional model override
 *
 * System prompts go in the top-level `system` param (Claude separates them
 * from the user/assistant turn list); we never put a system role inside
 * `messages`.
 */

import Anthropic from "@anthropic-ai/sdk";
import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";
import { HttpError } from "../../middleware/error-handler.js";
import { AnalysisEvents } from "./classifier/events.js";
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  specEventFromBuffer,
  type ClassifierPort,
  type ClassifyOptions,
  type GoalForClassification,
} from "./classifier/goal-prompt.js";
import type { AnalysisEvent } from "./classifier/events.js";
import { aiUnconfigured } from "./unconfigured.js";

/** Provenance tag stored and returned with every AI result. */
export const ANTHROPIC_ID = "anthropic";

/**
 * Which backend serves Claude. All three speak the identical
 * `messages.create` API — only the client, the credentials and the
 * model-id format differ.
 *
 *   litellm  eSpace's LiteLLM gateway. One virtual key, and the gateway
 *            holds the AWS credentials. This is the supported path to
 *            Bedrock — direct Bedrock access is being switched off.
 *   bedrock  LEGACY. Talks to Amazon Bedrock directly with AWS creds.
 *   direct   api.anthropic.com with an ANTHROPIC_API_KEY.
 *
 * Selected by ANTHROPIC_BACKEND. When that is unset we honour the older
 * ANTHROPIC_BEDROCK flag so environments mid-migration keep working, then
 * fall back to whichever credential is actually present.
 */
export type AnthropicBackend = "litellm" | "bedrock" | "direct";

const LITELLM_DEFAULT_BASE_URL = "https://litellm.espace.ws";

/**
 * Resolve the backend AND why it was chosen.
 *
 * The reason matters as much as the answer. Every branch below is a
 * silent decision: nothing fails, a request just quietly goes somewhere
 * other than where whoever set the env expected. The legacy branch in
 * particular means an environment can be fully migrated in code and
 * still route to Bedrock forever because one stale variable outranks the
 * default — visible only as an absence of traffic in the gateway's logs,
 * which is close to impossible to notice.
 */
export function resolveAnthropicBackend(): {
  backend: AnthropicBackend;
  source: string;
} {
  const explicit = (process.env.ANTHROPIC_BACKEND || "").trim().toLowerCase();
  if (explicit === "litellm" || explicit === "bedrock" || explicit === "direct") {
    return { backend: explicit, source: "ANTHROPIC_BACKEND" };
  }

  const legacyBedrock = (process.env.ANTHROPIC_BEDROCK || "").trim().toLowerCase();
  if (legacyBedrock === "1" || legacyBedrock === "true" || legacyBedrock === "yes") {
    return {
      backend: "bedrock",
      source:
        "ANTHROPIC_BEDROCK (legacy flag — set ANTHROPIC_BACKEND=litellm to migrate)",
    };
  }

  // No explicit choice: a direct key with no gateway key means this env
  // predates the migration and should keep talking to api.anthropic.com.
  if (process.env.ANTHROPIC_API_KEY && !process.env.LITELLM_API_KEY) {
    return {
      backend: "direct",
      source: "inferred (ANTHROPIC_API_KEY set, LITELLM_API_KEY absent)",
    };
  }
  return { backend: "litellm", source: "default" };
}

export function anthropicBackend(): AnthropicBackend {
  return resolveAnthropicBackend().backend;
}

/**
 * Gateway origin. The Anthropic SDK appends `/v1/messages` itself, but the
 * LiteLLM UI displays the OpenAI-style `…/v1` base URL, so a pasted value
 * with `/v1` on the end is the likely mistake — trim it rather than issue
 * every request against `/v1/v1/messages`.
 */
function litellmBaseUrl(): string {
  const raw = (process.env.LITELLM_BASE_URL || LITELLM_DEFAULT_BASE_URL).trim();
  return raw.replace(/\/+$/, "").replace(/\/v1$/, "");
}

/**
 * Default model — Sonnet, strong + cost-sane (classification + grading run
 * one call per goal / per PR). Override via ANTHROPIC_MODEL.
 *
 * The id is backend-specific, so each backend carries its own default:
 *   litellm  the model NAME as configured on the gateway, NOT an Anthropic
 *            or Bedrock id. `claude-sonnet-5` is the alias eSpace's gateway
 *            publishes; if the Models page in the LiteLLM UI ever lists
 *            something else, set ANTHROPIC_MODEL (or LITELLM_MODEL).
 *   bedrock  region-/inference-profile-specific, carrying an `anthropic.`
 *            (often `us.anthropic.…:0`) prefix — best-effort only, set
 *            ANTHROPIC_MODEL to your account's exact id.
 */
/**
 * Does this id look like a Bedrock model / inference-profile rather than a
 * gateway alias? Bedrock ids carry a vendor prefix (`anthropic.…`), usually
 * behind a region prefix (`us.`, `eu.`, `apac.`) and sometimes with a `:0`
 * version suffix. Gateway aliases are bare names like `claude-sonnet-5`.
 *
 * Worth detecting because ANTHROPIC_MODEL is read before the backend
 * switch, so a value left over from Bedrock silently follows the migration
 * across and every request 403s on a model the gateway will not route.
 */
export function looksLikeBedrockModelId(id: string): boolean {
  return /^(?:[a-z]{2,5}\.)?anthropic\./i.test(id.trim());
}

export function anthropicModel(): string {
  if (process.env.ANTHROPIC_MODEL) return process.env.ANTHROPIC_MODEL;
  switch (anthropicBackend()) {
    case "bedrock":
      return "anthropic.claude-sonnet-4-6";
    case "litellm":
      return process.env.LITELLM_MODEL || "claude-sonnet-5";
    default:
      return "claude-sonnet-4-6";
  }
}

type AnyClient = Anthropic | AnthropicBedrock;
let client: AnyClient | null = null;

function getClient(): AnyClient {
  if (client) return client;
  const backend = anthropicBackend();

  if (backend === "litellm") {
    const key = process.env.LITELLM_API_KEY;
    if (!key) {
      throw aiUnconfigured(
        "Claude has no credentials. Set LITELLM_API_KEY to your LiteLLM virtual key in the API env and restart.",
      );
    }
    // LiteLLM exposes Anthropic's own /v1/messages surface, so the stock
    // SDK works unchanged against it — only the base URL and the key
    // change. The SDK sends the key as `x-api-key`; the Bearer header is
    // added because gateway deployments may read either one.
    client = new Anthropic({
      baseURL: litellmBaseUrl(),
      apiKey: key,
      defaultHeaders: { Authorization: `Bearer ${key}` },
    });
    return client;
  }

  if (backend === "bedrock") {
    // AnthropicBedrock resolves AWS creds from the standard chain
    // (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN, or an
    // IAM role). Region defaults to us-east-1 if AWS_REGION is unset.
    client = new AnthropicBedrock(
      process.env.AWS_REGION ? { awsRegion: process.env.AWS_REGION } : {},
    );
    return client;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw aiUnconfigured(
      "Claude has no credentials. Set ANTHROPIC_API_KEY, or point at the LiteLLM gateway with ANTHROPIC_BACKEND=litellm + LITELLM_API_KEY, in the API env and restart.",
    );
  }
  client = new Anthropic({ apiKey });
  return client;
}

function textOf(blocks: Anthropic.Messages.ContentBlock[]): string {
  return blocks
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim();
}

interface CompleteInput {
  system?: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  maxTokens?: number;
  /**
   * Wall-clock budget for the round trip. Worth setting on any call that can
   * produce a long reply: without it the SDK waits far longer than the proxy
   * in front of this API will, and the caller is severed mid-flight with no
   * status and no message to show the user. Failing on OUR terms lets us say
   * something useful instead.
   */
  timeoutMs?: number;

  /**
   * Called as text arrives. Passing this switches the request to the
   * streaming API — same inputs, same return value, the reply is just
   * assembled from deltas instead of arriving whole.
   *
   * Two things change for the better when it streams. Bytes move on the
   * upstream connection continuously, so no idle-timeout anywhere in the
   * path can mistake a long generation for a dead one; and the caller gets
   * a liveness signal it can forward to ITS client, which is what keeps a
   * proxy from severing a slow response mid-flight.
   */
  onDelta?: (text: string) => void;
}

/**
 * One non-streaming completion — used by chat + the two graders. The
 * grader prompts already instruct "return ONE JSON object, no prose"; the
 * caller parses `content` defensively. Thinking is left off (omitted) so
 * the model answers directly.
 */
export async function anthropicComplete(
  opts: CompleteInput,
): Promise<{
  content: string;
  model: string;
  usage: unknown;
  /**
   * Why the model stopped. `"max_tokens"` means the reply was CUT OFF, which
   * for a JSON-returning prompt yields a half-written object — surfaced so
   * callers can say "the answer was too long" instead of the much less useful
   * "that wasn't valid JSON".
   */
  stopReason: string | null;
}> {
  const c = getClient();
  const body = {
    model: anthropicModel(),
    max_tokens: opts.maxTokens ?? 2048,
    ...(opts.system ? { system: opts.system } : {}),
    messages: opts.messages,
  };

  /**
   * A wall-clock budget and automatic retries are contradictory: the SDK
   * retries twice by default, so a caller asking to fail at 25s instead
   * failed at 75s, long after whatever it was racing had given up. Worse,
   * the later attempts run with nobody listening — burning gateway
   * capacity to produce an answer that is discarded. When the caller has
   * named a deadline, honour it exactly and do not retry past it.
   */
  const requestOpts = opts.timeoutMs
    ? [{ timeout: opts.timeoutMs, maxRetries: 0 }]
    : [];

  let msg: Anthropic.Messages.Message;
  try {
    if (opts.onDelta) {
      const stream = c.messages.stream(body, ...requestOpts);
      stream.on("text", (text) => opts.onDelta?.(text));
      msg = await stream.finalMessage();
    } else {
      msg = await c.messages.create(body, ...requestOpts);
    }
  } catch (err) {
    throw mapSdkError(err);
  }
  return {
    content: textOf(msg.content),
    model: msg.model,
    usage: msg.usage,
    stopReason: msg.stop_reason ?? null,
  };
}

/**
 * One streamed turn with tools, for the home page's agent (modules/agent).
 * Tools and the system prompt are cached: they are the same for every step
 * of every conversation, and far longer than the messages.
 */
export async function anthropicTurn(turn: {
  system: string;
  tools: Anthropic.Tool[];
  messages: Anthropic.MessageParam[];
  signal: AbortSignal;
  onText(delta: string): void;
  onToolStart(call: { id: string; name: string }): void;
}): Promise<Anthropic.Message> {
  const c = getClient();
  try {
    const stream = c.messages.stream(
      {
        model: anthropicModel(),
        max_tokens: 16_000,
        // Tools come before the system prompt, so this one point caches both.
        system: [{ type: "text", text: turn.system, cache_control: { type: "ephemeral" } }],
        tools: turn.tools,
        messages: turn.messages,
      },
      { signal: turn.signal },
    );
    stream.on("text", (delta) => turn.onText(delta));
    stream.on("streamEvent", (event) => {
      if (event.type === "content_block_start" && event.content_block.type === "tool_use") turn.onToolStart(event.content_block);
    });
    return await stream.finalMessage();
  } catch (err) {
    throw mapSdkError(err);
  }
}

/**
 * Map SDK errors onto the app's HttpError shape.
 * Duck-typed on `.status` so it works for both the direct and Bedrock
 * SDK error classes.
 */
function mapSdkError(err: unknown): HttpError {
  // A timeout we imposed ourselves, not an upstream failure — the model was
  // still writing when we ran out of budget. Say what actually happened and
  // what to do about it, rather than reporting it as a provider error.
  const name = (err as { name?: unknown })?.name;
  if (name === "APIConnectionTimeoutError" || name === "AbortError") {
    return new HttpError(
      504,
      "ai_response_timeout",
      "That took too long to turn into a tracker. A shorter document — or just the part you actually want tracked — will come back quickly.",
    );
  }
  const status = (err as { status?: unknown })?.status;
  if (typeof status === "number") {
    const rateLimited = status === 429;
    return new HttpError(
      status,
      rateLimited ? "ai_provider_rate_limited" : "ai_provider_error",
      `Claude ${status}: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      rateLimited ? 30_000 : undefined,
    );
  }
  return new HttpError(
    502,
    "ai_provider_unreachable",
    `Network error reaching Claude: ${err instanceof Error ? err.message : String(err)}`,
  );
}

/* ─────────────────────── classifier ─────────────────────── */

/**
 * Classify ONE goal with Claude. Non-streaming per goal (we get the whole
 * spec JSON in one call, then validate via the shared `specEventFromBuffer`)
 * — the per-goal start/classified/failed events drive the analyst UI.
 */
async function* classifyOneGoalAnthropic(
  goal: GoalForClassification,
  c: AnyClient,
  signal?: AbortSignal,
): AsyncGenerator<AnalysisEvent, void, unknown> {
  yield AnalysisEvents.goalStarted({
    goalId: goal.id,
    title: goal.title,
    parentL1: goal.parentL1Title,
  });

  let text: string;
  try {
    const msg = await c.messages.create(
      {
        model: anthropicModel(),
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildUserPrompt(goal) }],
      },
      signal ? { signal } : {},
    );
    text = textOf(msg.content);
  } catch (err) {
    if (signal?.aborted) return;
    yield AnalysisEvents.goalFailed({
      goalId: goal.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  yield specEventFromBuffer(goal, text);
}

/**
 * Build the classifier port. Up to `concurrency` goals run at once and
 * whichever event resolves first is yielded, so the NDJSON stream
 * interleaves per-goal progress.
 */
export function createAnthropicClassifier(concurrency = 3): ClassifierPort {
  const cap = Math.max(1, Math.min(10, concurrency));
  const c = getClient();

  return {
    async *classify(
      goals: GoalForClassification[],
      options: ClassifyOptions = {},
    ): AsyncGenerator<AnalysisEvent, void, unknown> {
      const startedAt = Date.now();
      yield AnalysisEvents.start({ totalGoals: goals.length, startedAt });
      if (goals.length === 0) {
        yield AnalysisEvents.complete({ count: 0, elapsedMs: 0 });
        return;
      }

      const queue = [...goals];
      let completedCount = 0;
      type Iter = AsyncGenerator<AnalysisEvent, void, unknown>;
      const iters = new Set<Iter>();
      const readers = new Map<Iter, Promise<IteratorResult<AnalysisEvent>>>();

      const startOne = (): boolean => {
        const goal = queue.shift();
        if (!goal) return false;
        const it = classifyOneGoalAnthropic(goal, c, options.signal);
        iters.add(it);
        readers.set(it, it.next());
        return true;
      };

      for (let i = 0; i < cap; i += 1) if (!startOne()) break;

      while (iters.size > 0) {
        if (options.signal?.aborted) break;
        const winner = await Promise.race(
          [...iters].map((it) =>
            (readers.get(it) as Promise<IteratorResult<AnalysisEvent>>).then(
              (res) => ({ it, res }),
            ),
          ),
        );
        const { it, res } = winner;
        if (res.done) {
          iters.delete(it);
          readers.delete(it);
          completedCount += 1;
          startOne();
          continue;
        }
        yield res.value;
        readers.set(it, it.next());
      }

      yield AnalysisEvents.complete({
        count: completedCount,
        elapsedMs: Date.now() - startedAt,
      });
    },
  };
}
