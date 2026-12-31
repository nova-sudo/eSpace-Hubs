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
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { changedView, onlyNamesFiles, type AppTool, type ChangeAsk, type ChartAsk, type LiveAsk, type LookAsk, type ViewBlock, type ViewRequest } from "./app-tools.js";
import { whatIsShown, type Arrangement } from "./arrange.js";
import type { Change, Undo } from "./changes.js";
import type { ChartBlock } from "./charts.js";
import { compose } from "./compose.js";
import type { AgentEvent, Emit, Interrupt } from "./events.js";
import type { DeliveredBlock } from "./delivered-work.js";
import type { ExploreBlock } from "./explore.js";
import type { LiveBlock } from "./live-blocks.js";
import type { MemoryStore } from "./profile.js";
import { toClaude, type PendingCall, type RunInput } from "./input.js";
import { describeCall, reasonForPerson, resultPictures, resultText, splitShow, type AgentTool, type Names, type ToolBox } from "./tools.js";
import type { WhatIfBlock } from "./what-if.js";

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

export interface Chart {
  title: string;
  blocks: ChartBlock[];
  /** The numbers, for the agent. */
  words: string;
}

/** What a part the app fills in became: usually one block, a chart can be one per goal. */
export interface FilledPart {
  blocks: Array<LiveBlock | ChartBlock | ExploreBlock | WhatIfBlock | DeliveredBlock>;
  words: string;
}

/** What the person now sees, in words: the agent must not claim more. */
function saidShown(tool: AppTool, content: Record<string, unknown>): string {
  if (tool.check === "arrange") return `The page now shows: ${whatIsShown(content as unknown as Arrangement)}.`;
  if (tool.activity === "page") return content.go ? `The user is on the ${String(content.page)} page now.` : `A link to the ${String(content.page)} page is shown. The user is still where they were.`;
  if (tool.activity !== "view") return "Shown to the user.";
  const { title, blocks } = content as { title: string; blocks: Array<{ type: string }> };
  return `The page now shows "${title}": ${blocks.map((b) => b.type).join(", ")}.`;
}

export interface RunDeps {
  model(turn: ModelTurn): Promise<Anthropic.Message>;
  toolBox: ToolBox;
  appTools: AppTool[];
  system: string;
  /** Facts about the moment the person wrote; goes with their message, so what tools say after it is newer. */
  note: string;
  /** What the ids in a call stand for, for the words of its confirmation (names.ts). */
  names(call: { name: string; args: Record<string, unknown> }): Promise<Names>;
  /** What a change does, in plain words with before and after (changes.ts), or null when there is nothing to add. */
  changeOf(name: string, args: Record<string, unknown>): Promise<Change | null>;
  /** The saved entry in words, when the person could delete it again. */
  undoOf(goalId: string, entryId: string): Promise<Undo | null>;
  /** What is wrong with an arrangement of the page, or null (arrange.ts). */
  checkArrangement(a: Arrangement): Promise<string | null>;
  /** A chart filled from the person's own data, with its numbers in words, or why there is none. */
  chart(ask: ChartAsk): Promise<Chart | string>;
  /** Rows of the person's real work, in words for the agent (explore.ts). */
  look(ask: LookAsk): Promise<string>;
  /** What is remembered about how they like things (profile.ts). */
  memory: MemoryStore;
  /** A view's parts filled from the person's own data, in order; a string says why one has nothing to show. */
  fill(asks: LiveAsk[]): Promise<Array<FilledPart | string>>;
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
const ANSWERED =
  "The user already answered this exact change in this turn and it was not made. They were not asked again. Say what happened, and don't repeat the call.";
const CARD_SHOWN =
  "Not shown. A ready-made card is already in front of the user in this answer, and a second view beside it says the same twice. To show both, put the card inside the view with a card part. For now add what it doesn't say in one or two sentences.";

const FILES_AS_WORDS =
  "Not shown. File names typed into a view can't be opened. Show the files with a deliverables part (user_id, and goal_id for one goal); beside it, write only what the files don't say by themselves.";

const SECOND_CARD = "[Not shown as a card: the user already has one in this answer. This is for you: say only what it adds to that card.]\n";

type ResultMeta = Extract<AgentEvent, { type: "TOOL_CALL_RESULT" }>["metadata"];

const UNDO = "delete_entry";
/** Changes that save one entry, which that tool can take back. */
const SAVES_ENTRY = new Set(["record_reading", "fill_period", "update_checklist"]);

function savedId(result: CallToolResult): string | null {
  for (const c of result.content) {
    if (c.type !== "text") continue;
    try {
      const { saved, id } = JSON.parse(c.text) as { saved?: unknown; id?: unknown };
      if (saved === true && typeof id === "string") return id;
    } catch {
      /* the words that come before the data */
    }
  }
  return null;
}

const ACTIONS_LISTED = "Not shown. The card in front of the user already lists these actions. Say which to start with, in one or two sentences.";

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

  /** `metadata` is for the person: what became of a change they allowed. */
  const answer = (call: PendingCall, content: string, isError = false, metadata?: ResultMeta): Anthropic.ToolResultBlockParam => {
    emit({ type: "TOOL_CALL_RESULT", messageId: randomUUID(), toolCallId: call.id, content, role: "tool", ...(metadata ? { metadata } : {}) });
    return { type: "tool_result", tool_use_id: call.id, content, ...(isError ? { is_error: true } : {}) };
  };
  /** The tools whose ready-made card is up in this answer. */
  const cardsUp = new Set<string>();
  /** The tool whose card is this answer; taken when the call starts, since a step's calls run side by side. */
  let answerCard: string | null = null;
  /** The step's calls run side by side; a view waits to see whether one of them brings a card. */
  let cardsIn: Promise<unknown> = Promise.resolve();
  /** Calls the person has answered in this turn that changed nothing, by what they do. */
  const settled = new Set<string>();
  const sameCall = (call: PendingCall) => JSON.stringify([call.name, call.args]);

  /** The views the person has in front of them, as they were asked for. */
  const views = new Map<string, ViewRequest>((input.forwardedProps.views ?? []).map(({ id, ...v }) => [id, v]));

  /** A view with its parts filled in, or a sentence when nothing is left of it. */
  const composed = async (parts: ViewBlock[]): Promise<{ blocks: unknown[]; request: ViewBlock[]; words: string } | string> => {
    const done = await compose(parts, { fill: deps.fill, toolBox });
    for (const { card } of done) {
      if (!card) continue;
      cardsUp.add(card);
      if (!card.startsWith("open_")) answerCard ??= card;
    }
    const said = done.flatMap((p) => p.words ?? []);
    // `from` counts the parts that are there, as the agent and the page do.
    const kept = done.map((p, i) => ({ ...p, part: parts[i]! })).filter((p) => p.blocks.length > 0);
    const blocks = kept.flatMap((p, from) => p.blocks.map((b) => ({ ...b, from })));
    if (blocks.some((b) => (b as { type?: unknown }).type === "review_waits")) said.push("review_waits fills in on the user's screen. You don't know its numbers, so don't state any.");
    return blocks.length ? { blocks, request: kept.map((p) => p.part), words: said.join("\n") } : said.join(" ");
  };

  /** Tools that show nothing on the page: what they read or keep goes back to the agent. */
  const runQuietTool = async (tool: AppTool, call: PendingCall, args: Record<string, unknown>): Promise<Anthropic.ToolResultBlockParam> => {
    try {
      if (tool.source === "look") return answer(call, await deps.look(args as unknown as LookAsk));
      const kept = tool.source === "remember" ? await deps.memory.add(String(args.text)) : (await deps.memory.list()).find((m) => m.id === args.id);
      if (typeof kept === "string" || !kept) return answer(call, kept ?? "Nothing is remembered under that id.", true);
      if (tool.source === "forget") await deps.memory.remove(kept.id);
      emit({ type: "ACTIVITY_SNAPSHOT", messageId: randomUUID(), activityType: "memory", content: { id: kept.id, text: kept.text, forgotten: tool.source === "forget" }, replace: true });
      return answer(call, `${tool.source === "forget" ? "Forgotten" : "Remembered"}: ${kept.text}. The user sees that and can undo it.`);
    } catch {
      return answer(call, BROKEN, true);
    }
  };

  const runAppTool = async (tool: AppTool, call: PendingCall): Promise<Anthropic.ToolResultBlockParam> => {
    const parsed = tool.schema.safeParse(call.args);
    if (!parsed.success) return answer(call, `Not shown. ${z.prettifyError(parsed.error)}`, true);
    if (!tool.activity || tool.activity === "memory") return runQuietTool(tool, call, parsed.data as Record<string, unknown>);
    if (tool.name === "show_view") {
      await cardsIn;
      if (cardsUp.size > 0) return answer(call, CARD_SHOWN, true);
    }
    if (tool.check) {
      await cardsIn;
      const { focus, pieces, actions } = parsed.data as Arrangement;
      // Plan folds its own timeline around them; anywhere else they would repeat the card's rows as pieces.
      const repeats = actions.length > 0 && focus.length + pieces.length === 0 && input.forwardedProps.page !== "plan";
      if (repeats && cardsUp.has("whats_next")) return answer(call, ACTIONS_LISTED, true);
      const problem = await deps.checkArrangement(parsed.data as Arrangement).catch(() => BROKEN);
      if (problem) return answer(call, `Not shown. ${problem}`, true);
    }
    let content = parsed.data as Record<string, unknown>;
    let numbers = "";
    let messageId: string = randomUUID();
    let request: ViewRequest | null = null;
    if (tool.source === "change") {
      const change = parsed.data as ChangeAsk;
      const old = views.get(change.view_id);
      if (!old) return answer(call, `Not shown. No view with the id "${change.view_id}" is on the page. Build it with show_view.`, true);
      const next = changedView(old, change);
      if (typeof next === "string") return answer(call, `Not shown. ${next}`, true);
      const checked = appByName.get("show_view")!.schema.safeParse(next);
      if (!checked.success) return answer(call, `Not shown. ${z.prettifyError(checked.error)}`, true);
      content = checked.data as Record<string, unknown>;
      messageId = change.view_id;
    }
    if (tool.source === "chart") {
      const chart = await deps.chart(content as unknown as ChartAsk).catch(() => BROKEN);
      if (typeof chart === "string") return answer(call, `Not shown. ${chart}`, true);
      content = { title: chart.title, blocks: chart.blocks.map((x) => ({ ...x, from: 0 })) };
      request = { title: chart.title, blocks: [{ type: "chart", ...(parsed.data as Record<string, unknown>) }] };
      numbers = ` ${chart.words}`;
    } else if (tool.activity === "view") {
      const { blocks } = content as unknown as { blocks: ViewBlock[] };
      if (input.forwardedProps.hub === "manager" && onlyNamesFiles(blocks)) return answer(call, FILES_AS_WORDS, true);
      const view = await composed(blocks);
      if (typeof view === "string") return answer(call, `Not shown. ${view}`, true);
      const { title, lead } = content as { title: string; lead?: string };
      content = { ...content, blocks: view.blocks };
      request = { title, ...(lead ? { lead } : {}), blocks: view.request };
      if (view.words) numbers = `\n${view.words}`;
    }
    if (request) {
      views.set(messageId, request);
      content = { ...content, request };
      numbers += `\nIts view_id is ${messageId}.`;
    }
    emit({ type: "ACTIVITY_SNAPSHOT", messageId, activityType: tool.activity, content, replace: true });
    return answer(call, saidShown(tool, content) + numbers);
  };

  /** The entry a save made, when it can be taken back. */
  const undoFor = async (goalId: unknown, result: CallToolResult): Promise<Undo | null> => {
    const id = byName.has(UNDO) ? savedId(result) : null;
    return id ? deps.undoOf(String(goalId), id).catch(() => null) : null;
  };

  /** `allowed`: the person said yes to this change, so they are told when it fails. */
  const runTool = async (tool: AgentTool, call: PendingCall, allowed = false): Promise<Anthropic.ToolResultBlockParam> => {
    const { show, args } = tool.cardUri ? splitShow(call.args) : { show: false, args: call.args };
    // One card answers; a second one of the same facts only pushes it away. A form is something to do, not an answer.
    const isForm = tool.name.startsWith("open_");
    const second = show && !isForm && answerCard !== null && answerCard !== tool.name;
    if (show && !isForm && !second) answerCard = tool.name;
    try {
      const result = await toolBox.call(tool.name, args);
      if (result.isError && answerCard === tool.name && !cardsUp.has(tool.name)) answerCard = null;
      const shown = show && !second && !result.isError;
      if (shown) {
        cardsUp.add(tool.name);
        emit({
          type: "ACTIVITY_SNAPSHOT",
          messageId: randomUUID(),
          activityType: "mcp-apps",
          content: { resourceUri: tool.cardUri, title: tool.title, toolInput: args, result },
          replace: true,
        });
      }
      const text = resultText(result);
      const undo = allowed && !result.isError && SAVES_ENTRY.has(tool.name) ? await undoFor(args.goal_id, result) : null;
      const metadata = allowed && result.isError ? { failed: reasonForPerson(text) } : undo ? { undo } : undefined;
      const told = shown ? "[The user sees this as a card. Add one or two sentences, and don't list it again.]\n" : second && !result.isError ? SECOND_CARD : "";
      const said = answer(call, told + text, result.isError === true, metadata);
      const pictures = result.isError ? [] : resultPictures(result);
      return pictures.length > 0 ? { ...said, content: [{ type: "text", text: told + text }, ...pictures] } : said;
    } catch {
      return answer(call, BROKEN, true, allowed ? { failed: "Something went wrong on our side." } : undefined);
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
      const allowed = tool && approved.has(interruptId(call));
      const result = allowed ? await runTool(tool, call, true) : answer(call, DECLINED);
      if (!allowed || result.is_error) settled.add(sameCall(call));
      results.push(result);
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

    const waiting: PendingCall[] = [];
    const refused = new Map<PendingCall, string>();
    const changes = new Map<PendingCall, Change | null>();
    for (const call of calls) {
      const tool = byName.get(call.name);
      if (!tool?.needsApproval) continue;
      if (settled.has(sameCall(call))) {
        refused.set(call, ANSWERED);
        continue;
      }
      const args = tool.cardUri ? splitShow(call.args).args : call.args;
      // A check that breaks says nothing about the call: ask, and let the save decide.
      const problem = await toolBox.check(tool.name, args).catch(() => null);
      if (problem) refused.set(call, `The user was not asked, and nothing was changed. ${problem}`);
      else {
        waiting.push(call);
        changes.set(call, await deps.changeOf(tool.name, args).catch(() => null));
      }
    }
    const now = calls.filter((c) => !waiting.includes(c));
    const read = new Map(
      now.flatMap((call) => {
        const tool = byName.get(call.name);
        return tool && !refused.has(call) ? [[call, runTool(tool, call)] as const] : [];
      }),
    );
    cardsIn = Promise.all(read.values());
    const results = await Promise.all(
      now.map((call) => {
        if (refused.has(call)) return answer(call, refused.get(call)!, true);
        const app = appByName.get(call.name);
        if (app) return runAppTool(app, call);
        return read.get(call) ?? answer(call, "There is no such tool.", true);
      }),
    );

    if (waiting.length > 0) {
      const none = (): Names => ({});
      const names = await Promise.all(waiting.map((call) => deps.names(call).catch(none)));
      return finish(
        waiting.map((call, i) => {
          const tool = byName.get(call.name)!;
          const approval = describeCall(tool, tool.cardUri ? splitShow(call.args).args : call.args, names[i], changes.get(call));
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

    // Words before a call stay on the screen, and the model likes to say them again after it.
    const spoken = reply.content.flatMap((b) => (b.type === "text" ? [b.text.trim()] : [])).filter(Boolean).join(" ");
    const lastResult = results.at(-1);
    if (spoken && lastResult) lastResult.content = `${lastResult.content as string}\n[${saidAlready(spoken)}]`;
    messages.push({ role: "user", content: results });
    // Choices were put in front of the person, or they are on another page now: the next move is theirs.
    if (calls.some((c, i) => appByName.get(c.name)?.endsTurn?.(c.args) && !results[i]!.is_error)) return finish();
  }

  const messageId = randomUUID();
  emit({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" });
  emit({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: "That took more steps than I allow myself. Tell me which part matters most and I'll do that first." });
  emit({ type: "TEXT_MESSAGE_END", messageId });
  finish();
}

const saidAlready = (words: string) =>
  `The user already reads this from you: "${words.length > 300 ? `${words.slice(0, 299)}…` : words}" It stays there. Don't say it again in other words: add only what is new, or end here.`;

const isText = (b: Anthropic.ContentBlockParam) => b.type === "text";

/**
 * A copy with the note beside the person's own latest message. Put after the
 * tool results it would look like the newest fact on every step, and the agent
 * would go back to the page it describes after having changed it.
 *
 * Two cache points: what came before the note is the same bytes in the next
 * question's request, and the end is the same bytes in this one's next step.
 */
function withNote(messages: Anthropic.MessageParam[], note: string): Anthropic.MessageParam[] {
  const out = messages.map((m) => ({ ...m, content: [...(m.content as Anthropic.ContentBlockParam[])] }));
  const cached = (b: Anthropic.ContentBlockParam) => ({ ...b, cache_control: { type: "ephemeral" } }) as Anthropic.ContentBlockParam;
  const asked = out.filter((m) => m.role === "user" && m.content.some(isText)).at(-1) ?? out.at(-1)!;
  const at = asked.content.map(isText).lastIndexOf(true);
  const end = at < 0 ? asked.content.length - 1 : at;
  asked.content.splice(end, 1, cached(asked.content[end]!), { type: "text", text: note });
  const last = out.at(-1)!.content;
  if (out.at(-1) !== asked) last.push(cached(last.pop()!));
  return out;
}
