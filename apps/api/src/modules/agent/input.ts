/**
 * The body of POST /agent/run (AG-UI `RunAgentInput`) and its translation to
 * Claude's messages. The browser holds the conversation, so everything here
 * is untrusted input. That is safe because it only shapes what the model
 * reads: every tool runs with the session user's own rights.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

const id = z.string().min(1).max(200);

const toolCall = z.object({
  id,
  type: z.literal("function").default("function"),
  function: z.object({ name: z.string().min(1).max(100), arguments: z.string().max(200_000) }),
});

const message = z.discriminatedUnion("role", [
  z.object({ id, role: z.literal("user"), content: z.string().max(100_000) }),
  z.object({
    id,
    role: z.literal("assistant"),
    content: z.string().max(100_000).optional(),
    toolCalls: z.array(toolCall).max(50).optional(),
  }),
  z.object({ id, role: z.literal("tool"), toolCallId: id, content: z.string().max(200_000) }),
]);

export const runInputSchema = z.object({
  threadId: id,
  runId: id,
  messages: z.array(message).min(1).max(600),
  /** What the person did in the cards on screen, and anything else the page wants known. */
  context: z.array(z.object({ description: z.string().max(500), value: z.string().max(20_000) })).max(30).default([]),
  forwardedProps: z
    .object({
      hub: z.string().max(40).optional(),
      /** The person spoke, and the reply will be read aloud. */
      voice: z.boolean().optional(),
      timeZone: z.string().max(80).optional(),
      /** The page the person has open, and the goal on it. Read by the model, so both are kept to plain names. */
      page: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
      goalId: z.string().regex(/^[\w:.-]{1,200}$/).optional(),
      /** The views on the page as they were asked for, newest first, so one can be changed. Its parts are checked when it is (app-tools.ts). */
      views: z
        .array(z.object({ id, title: z.string().min(1).max(200), lead: z.string().max(400).optional(), blocks: z.array(z.record(z.string(), z.unknown())).min(1).max(8) }))
        .max(3)
        .optional(),
    })
    .default({}),
  resume: z
    .array(
      z.object({
        interruptId: id,
        status: z.enum(["resolved", "cancelled"]),
        payload: z.object({ approved: z.boolean() }).optional(),
      }),
    )
    .max(50)
    .optional(),
});

export type RunInput = z.infer<typeof runInputSchema>;

export interface PendingCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

const STOPPED = "No result: this was interrupted. If it changes something, check whether it was saved before doing it again.";

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Claude needs strict turns: every tool call answered in the very next user
 * message, and nothing else answered. A stopped run or an ignored approval
 * leaves calls open, so those get an answer here. With `resume`, the calls of
 * the last assistant message are returned as `pending` for the caller to run.
 */
export function toClaude(input: Pick<RunInput, "messages" | "resume">): {
  messages: Anthropic.MessageParam[];
  pending: PendingCall[];
} {
  const out: Anthropic.MessageParam[] = [];
  let open = new Map<string, PendingCall>();

  const user = (block: Anthropic.ContentBlockParam) => {
    const last = out.at(-1);
    if (last?.role === "user") (last.content as Anthropic.ContentBlockParam[]).push(block);
    else out.push({ role: "user", content: [block] });
  };
  const closeOpen = () => {
    for (const call of open.values()) user({ type: "tool_result", tool_use_id: call.id, content: STOPPED });
    open = new Map();
  };

  for (const m of input.messages) {
    if (m.role === "tool") {
      if (!open.delete(m.toolCallId)) continue;
      user({ type: "tool_result", tool_use_id: m.toolCallId, content: m.content || "(empty)" });
      continue;
    }
    closeOpen();
    if (m.role === "user") {
      if (m.content.trim()) user({ type: "text", text: m.content });
      continue;
    }
    const calls = (m.toolCalls ?? []).map((c) => ({ id: c.id, name: c.function.name, args: parseArgs(c.function.arguments) }));
    const blocks: Anthropic.ContentBlockParam[] = [];
    if (m.content?.trim()) blocks.push({ type: "text", text: m.content });
    for (const c of calls) blocks.push({ type: "tool_use", id: c.id, name: c.name, input: c.args });
    if (blocks.length === 0) continue;
    const last = out.at(-1);
    if (last?.role === "assistant") (last.content as Anthropic.ContentBlockParam[]).push(...blocks);
    else out.push({ role: "assistant", content: blocks });
    open = new Map(calls.map((c) => [c.id, c]));
  }

  if (input.resume) return { messages: out, pending: [...open.values()] };
  closeOpen();
  return { messages: out, pending: [] };
}
