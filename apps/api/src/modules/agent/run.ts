/**
 * One agent run: ask Claude, run the tools it picks, repeat until it is done
 * or needs the person. Its model, tools and output are injected, so
 * agent.test.ts drives it without a network or a database.
 *
 * Tools that only read run at once. A tool that changes something never runs
 * here on the model's word: the run ends with an AG-UI interrupt, the person
 * answers, and the next run carries out (or drops) exactly the call they saw.
 */

import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { AppTool } from "./app-tools.js";
import { whatIsShown, type Arrangement } from "./arrange.js";
import type { Emit, Interrupt } from "./events.js";
import { toClaude, type PendingCall, type RunInput } from "./input.js";
import { describeCall, resultText, splitShow, type AgentTool, type ToolBox } from "./tools.js";

/** Model calls in one run. Far above a normal question; stops a loop. */
const MAX_STEPS = 12;

export interface ModelTurn {
  system: string;
  tools: Anthropic.Tool[];
  messages: Anthropic.MessageParam[];
  signal: AbortSignal;
  onText(delta: string): void;
  onToolStart(call: { id: string; name: string }): void;
}

export interface GoalChart {
  title: string;
  /** What a point counts. */
  unit: string;
  points: Array<{ label: string; value: number }>;
}

/** What the person now sees, in words: the agent must not claim more. */
function saidShown(tool: AppTool, content: Record<string, unknown>): string {
  if (tool.check === "arrange") return `The page now shows: ${whatIsShown(content as unknown as Arrangement)}.`;
  if (tool.activity !== "view") return "Shown to the user.";
  const { title, blocks } = content as { title: string; blocks: Array<{ type: string }> };
  return `The page now shows "${title}": ${blocks.map((b) => b.type).join(", ")}.`;
}

export interface RunDeps {
  model(turn: ModelTurn): Promise<Anthropic.Message>;
  toolBox: ToolBox;
  appTools: AppTool[];
  system: string;
  /** Appended after the last message on every model call. */
  note: string;
  goalTitles(): Promise<Map<string, string>>;
  /** The person's plan actions by id, for the words of a confirmation. */
  actionTitles(): Promise<Map<string, string>>;
  /** What is wrong with an arrangement of the page, or null (arrange.ts). */
  checkArrangement(a: Arrangement): Promise<string | null>;
  /** A chart of what the person logged for a goal, or why there is none. */
  goalChart(goalId: string): Promise<GoalChart | string>;
  /**
   * A server-only signature of a call. It is part of the approval's id, so
   * what runs after "yes" is exactly the call the person was shown.
   */
  sign(call: PendingCall): string;
  emit: Emit;
  signal: AbortSignal;
}

const BROKEN = "This didn't work. Try again, or tell the user it is unavailable.";
const DECLINED = "The user said no. Nothing was changed.";

export async function runAgent(input: RunInput, deps: RunDeps): Promise<void> {
  const { emit, toolBox, signal } = deps;
  const { threadId, runId } = input;
  const interruptId = (call: PendingCall) => `approve:${deps.sign(call)}`;
  const byName = new Map(toolBox.tools.map((t) => [t.name, t]));
  const appByName = new Map(deps.appTools.map((t) => [t.name, t]));
  const toolDefs: Anthropic.Tool[] = [
    ...deps.appTools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: z.toJSONSchema(t.schema, { io: "input" }) as Anthropic.Tool["input_schema"],
    })),
    ...toolBox.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema as Anthropic.Tool["input_schema"],
    })),
  ];

  const finish = (interrupts: Interrupt[] = []) =>
    emit({
      type: "RUN_FINISHED",
      threadId,
      runId,
      outcome: interrupts.length ? { type: "interrupt", interrupts } : { type: "success" },
    });

  const answer = (call: PendingCall, content: string, isError = false): Anthropic.ToolResultBlockParam => {
    emit({ type: "TOOL_CALL_RESULT", messageId: randomUUID(), toolCallId: call.id, content, role: "tool" });
    return { type: "tool_result", tool_use_id: call.id, content, ...(isError ? { is_error: true } : {}) };
  };

  const runAppTool = async (tool: AppTool, call: PendingCall): Promise<Anthropic.ToolResultBlockParam> => {
    const parsed = tool.schema.safeParse(call.args);
    if (!parsed.success) return answer(call, `Not shown. ${z.prettifyError(parsed.error)}`, true);
    if (tool.check) {
      const problem = await deps.checkArrangement(parsed.data as Arrangement).catch(() => BROKEN);
      if (problem) return answer(call, `Not shown. ${problem}`, true);
    }
    let content = parsed.data as Record<string, unknown>;
    let numbers = "";
    if (tool.source === "goalChart") {
      const chart = await deps.goalChart(String(content.goal_id)).catch(() => BROKEN);
      if (typeof chart === "string") return answer(call, `Not shown. ${chart}`, true);
      content = { title: chart.title, blocks: [{ type: "chart", title: chart.unit, points: chart.points }] };
      numbers = ` ${chart.unit}, oldest first: ${chart.points.map((p) => `${p.label}: ${p.value}`).join(", ")}.`;
    }
    emit({ type: "ACTIVITY_SNAPSHOT", messageId: randomUUID(), activityType: tool.activity, content, replace: true });
    return answer(call, saidShown(tool, content) + numbers);
  };

  const runTool = async (tool: AgentTool, call: PendingCall): Promise<Anthropic.ToolResultBlockParam> => {
    const { show, args } = tool.cardUri ? splitShow(call.args) : { show: false, args: call.args };
    try {
      const result = await toolBox.call(tool.name, args);
      const shown = show && !result.isError;
      if (shown) {
        emit({
          type: "ACTIVITY_SNAPSHOT",
          messageId: randomUUID(),
          activityType: "mcp-apps",
          content: { resourceUri: tool.cardUri, title: tool.title, toolInput: args, result },
          replace: true,
        });
      }
      return answer(call, (shown ? "[The user sees this as a card.]\n" : "") + resultText(result), result.isError === true);
    } catch {
      return answer(call, BROKEN, true);
    }
  };

  emit({ type: "RUN_STARTED", threadId, runId });
  const { messages, pending } = toClaude(input);

  if (pending.length > 0) {
    const approved = new Set(
      (input.resume ?? []).filter((r) => r.status === "resolved" && r.payload?.approved === true).map((r) => r.interruptId),
    );
    const results: Anthropic.ToolResultBlockParam[] = [];
    // One at a time: two changes to the same goal tree must not race.
    for (const call of pending) {
      const tool = byName.get(call.name);
      results.push(tool && approved.has(interruptId(call)) ? await runTool(tool, call) : answer(call, DECLINED));
    }
    // Some calls of that turn may already be answered; all answers share one message.
    const last = messages.at(-1);
    if (last?.role === "user") (last.content as Anthropic.ContentBlockParam[]).push(...results);
    else messages.push({ role: "user", content: results });
  }

  if (messages.at(-1)?.role !== "user") {
    emit({ type: "RUN_ERROR", message: "There is nothing to answer yet.", code: "nothing_to_do" });
    return;
  }

  for (let step = 0; step < MAX_STEPS; step++) {
    if (signal.aborted) return;
    const messageId = randomUUID();
    let speaking = false;
    const say = (delta: string) => {
      if (!delta) return;
      if (!speaking) emit({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" });
      speaking = true;
      emit({ type: "TEXT_MESSAGE_CONTENT", messageId, delta });
    };
    const titleOf = (name: string) => byName.get(name)?.title ?? appByName.get(name)?.title ?? "Working on it";

    const reply = await deps.model({
      system: deps.system,
      tools: toolDefs,
      messages: withNote(messages, deps.note),
      signal,
      onText: say,
      onToolStart: ({ id, name }) =>
        emit({ type: "TOOL_CALL_START", toolCallId: id, toolCallName: name, parentMessageId: messageId, metadata: { title: titleOf(name) } }),
    });
    if (signal.aborted) return;

    const calls = reply.content.flatMap((b): PendingCall[] =>
      b.type === "tool_use" ? [{ id: b.id, name: b.name, args: (b.input ?? {}) as Record<string, unknown> }] : [],
    );
    for (const call of calls) {
      emit({ type: "TOOL_CALL_ARGS", toolCallId: call.id, delta: JSON.stringify(call.args) });
      emit({ type: "TOOL_CALL_END", toolCallId: call.id });
    }

    if (reply.stop_reason !== "tool_use" || calls.length === 0) {
      if (reply.stop_reason === "refusal") say("I can't help with that one.");
      else if (reply.stop_reason === "max_tokens") say(" (That got too long, so I stopped. Ask me to go on.)");
      else if (!speaking && step === 0) say("I don't have an answer for that. Try asking it another way.");
      if (speaking) emit({ type: "TEXT_MESSAGE_END", messageId });
      return finish();
    }
    if (speaking) emit({ type: "TEXT_MESSAGE_END", messageId });
    messages.push({ role: "assistant", content: reply.content as Anthropic.ContentBlockParam[] });

    const waiting = calls.filter((c) => byName.get(c.name)?.needsApproval);
    const results = await Promise.all(
      calls
        .filter((c) => !waiting.includes(c))
        .map((call) => {
          const app = appByName.get(call.name);
          if (app) return runAppTool(app, call);
          const tool = byName.get(call.name);
          return tool ? runTool(tool, call) : answer(call, "There is no such tool.", true);
        }),
    );

    if (waiting.length > 0) {
      const none = () => new Map<string, string>();
      const [titles, actions] = await Promise.all([deps.goalTitles().catch(none), deps.actionTitles().catch(none)]);
      return finish(
        waiting.map((call) => {
          const tool = byName.get(call.name)!;
          const approval = describeCall(tool, tool.cardUri ? splitShow(call.args).args : call.args, titles, actions);
          return {
            id: interruptId(call),
            reason: "tool_call",
            message: approval.title,
            toolCallId: call.id,
            responseSchema: { type: "object", properties: { approved: { type: "boolean" } }, required: ["approved"] },
            metadata: { approval },
          };
        }),
      );
    }

    messages.push({ role: "user", content: results });
    // Choices were put in front of the person: the next move is theirs.
    if (calls.some((c, i) => appByName.get(c.name)?.endsTurn && !results[i]!.is_error)) return finish();
  }

  const messageId = randomUUID();
  emit({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" });
  emit({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: "That took more steps than I allow myself. Tell me which part matters most and I'll do that first." });
  emit({ type: "TEXT_MESSAGE_END", messageId });
  finish();
}

/** A copy with the note after the last user message, and the cache point just before it. */
function withNote(messages: Anthropic.MessageParam[], note: string): Anthropic.MessageParam[] {
  const last = messages.at(-1)!;
  const blocks = [...(last.content as Anthropic.ContentBlockParam[])];
  const end = blocks.pop()!;
  return [
    ...messages.slice(0, -1),
    {
      role: "user",
      content: [
        ...blocks,
        { ...end, cache_control: { type: "ephemeral" } } as Anthropic.ContentBlockParam,
        { type: "text", text: note },
      ],
    },
  ];
}
