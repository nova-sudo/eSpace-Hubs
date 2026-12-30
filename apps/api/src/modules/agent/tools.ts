/**
 * The agent's hands: the MCP server's own tools, called in-process by a real
 * MCP client. The web agent and an outside assistant therefore share one set
 * of tools, access rules, validation and audit rows; nothing is redefined here
 * except which tools the model may call by itself.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Change } from "./changes.js";
import type { Approval } from "./events.js";
import { dated } from "../mcp/submissions.js";

/**
 * Tools the model never gets. The person decides these on a card: they reach
 * another person at once, or their arguments are too large to check in a
 * confirmation.
 */
const PERSON_ONLY = new Set([
  "decide_approval",
  "set_goal_grade",
  "answer_grade_dispute",
  "decide_claim",
  "assign_goal",
  "save_tracker",
  "save_completion_plan",
]);

/** The model's own argument on tools with a card; removed before the call. */
const SHOW = "show";

export interface AgentTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The card that draws its result, if it has one. */
  cardUri: string | null;
  /** It changes something, so the person confirms each call. */
  needsApproval: boolean;
  destructive: boolean;
}

interface ToolMeta {
  ui?: { resourceUri?: string; visibility?: string[] };
}

export interface ToolBox {
  tools: AgentTool[];
  call(name: string, args: Record<string, unknown>): Promise<CallToolResult>;
  /** Why this change would be refused, or null when it would be saved. Stores nothing. */
  check(name: string, args: Record<string, unknown>): Promise<string | null>;
  close(): Promise<void>;
}

function withShow(schema: Record<string, unknown>): Record<string, unknown> {
  return {
    ...schema,
    properties: {
      ...(schema.properties as Record<string, unknown> | undefined),
      [SHOW]: { type: "boolean", description: "true puts this tool's card in front of the user; false only gives you the data." },
    },
    required: [...((schema.required as string[] | undefined) ?? []), SHOW],
  };
}

/** Split off the model's `show` choice from the tool's real arguments. */
export function splitShow(args: Record<string, unknown>): { show: boolean; args: Record<string, unknown> } {
  const { [SHOW]: show, ...rest } = args;
  return { show: show !== false, args: rest };
}

export async function openToolBox(server: McpServer, check: ToolBox["check"]): Promise<ToolBox> {
  const client = new Client({ name: "eSpace Hubs web", version: "1.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);

  const { tools } = await client.listTools();
  const forModel = tools.flatMap((t): AgentTool[] => {
    const ui = (t._meta as ToolMeta | undefined)?.ui;
    if (PERSON_ONLY.has(t.name) || (ui?.visibility && !ui.visibility.includes("model"))) return [];
    const cardUri = ui?.resourceUri ?? null;
    const schema = t.inputSchema as Record<string, unknown>;
    return [
      {
        name: t.name,
        title: t.title ?? t.name.replaceAll("_", " "),
        description: t.description ?? "",
        inputSchema: cardUri ? withShow(schema) : schema,
        cardUri,
        // A tool that doesn't say it only reads is treated as one that writes.
        needsApproval: t.annotations?.readOnlyHint !== true,
        destructive: t.annotations?.destructiveHint !== false,
      },
    ];
  });

  return {
    tools: forModel,
    // The composer can take over a minute; the SDK's default gives up at 60s.
    call: (name, args) =>
      client.callTool({ name, arguments: args }, undefined, { timeout: 5 * 60_000 }) as Promise<CallToolResult>,
    check,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** Longest tool result the model reads. Cards always get the whole result. */
const MAX_RESULT_CHARS = 40_000;

export function resultText(result: CallToolResult): string {
  const text = result.content.map((c) => (c.type === "text" ? c.text : "")).filter(Boolean).join("\n");
  if (text.length <= MAX_RESULT_CHARS) return text || "(empty)";
  return `${text.slice(0, MAX_RESULT_CHARS)}\n[Cut here: ${text.length - MAX_RESULT_CHARS} more characters. Ask for less at a time to see the rest.]`;
}

/** The pictures in a result, for the model. The conversation in the browser keeps only the words. */
export function resultPictures(result: CallToolResult): Anthropic.ImageBlockParam[] {
  return result.content.flatMap((c) =>
    c.type === "image"
      ? [{ type: "image" as const, source: { type: "base64" as const, media_type: c.mimeType as "image/png", data: c.data } }]
      : [],
  );
}

/** A tool's error for the person: without the sentences that tell the assistant which tool to use next. */
export function reasonForPerson(text: string): string {
  const kept = text.split(/(?<=[.!?])\s+/).filter((s) => !/[a-z]_[a-z]/i.test(s)).join(" ").trim();
  return kept || "It wasn't accepted.";
}

// ─── what the person is asked to confirm ────────────────────────────

export const words = (key: string) => {
  const s = key.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Action id → what the person knows it by. Actions with the same title also carry their due date and id. */
export function actionTitles(
  plan: { goals: ReadonlyArray<{ actions: ReadonlyArray<{ id: string; title: string; due: string | null }> }> } | null,
): Map<string, string> {
  const actions = plan?.goals.flatMap((g) => g.actions) ?? [];
  const uses = new Map<string, number>();
  for (const a of actions) uses.set(a.title, (uses.get(a.title) ?? 0) + 1);
  return new Map(
    actions.map((a) => [a.id, uses.get(a.title) === 1 ? a.title : `${a.title} (${a.due ? `due ${a.due}, ` : ""}${a.id})`]),
  );
}

/** Id → name, by what the argument that holds the id is called: `goal` for goal_id, goalIds or goal_ids. */
export type Names = Readonly<Record<string, ReadonlyMap<string, string>>>;

/** "Edit 1: action id" → "action". Null when the argument doesn't hold an id. */
function kindOf(label: string): string | null {
  const last = label.toLowerCase().split(": ").at(-1)!.replace(/ \d+$/, "");
  return / ids?$/.test(last) ? last.replace(/ ids?$/, "") : null;
}

/** Kinds of notification, the one place where a word of ours is a value. */
const spoken = (label: string, value: string) => (/^(un)?mute$/i.test(label) ? value.replaceAll("_", " ") : value);

/**
 * Every argument in words, with ids shown as names. Nothing is left out: the
 * person must be able to see all of what they allow. A name only stands in for
 * an argument that is called an id of that kind, so a text that happens to
 * look like an id stays as it was written. `change` names the action in plain
 * words and says what is there now (changes.ts).
 */
export function describeCall(
  tool: Pick<AgentTool, "title" | "destructive"> & { inputSchema?: AgentTool["inputSchema"] },
  args: Record<string, unknown>,
  names: Names = {},
  change: Change | null = null,
): Approval {
  const facts: Approval["facts"] = [];
  const nameOf = (label: string, value: unknown) => names[kindOf(label) ?? ""]?.get(String(value));
  const add = (label: string, value: unknown): void => {
    if (value === undefined || value === null || value === "") return;
    if (Array.isArray(value)) {
      if (value.every((v) => typeof v !== "object")) {
        if (value.length === 0) return;
        const named = value.map((v) => nameOf(label, v));
        facts.push({
          label: named.every(Boolean) ? label.replace(/ ids?$/i, "s") : label,
          value: value.map((v, i) => named[i] ?? spoken(label, String(v))).join(value.length > 1 && named.some(Boolean) ? "; " : ", "),
        });
      } else value.forEach((v, i) => add(`${label} ${i + 1}`, v));
      return;
    }
    if (typeof value === "object") {
      for (const [k, v] of Object.entries(value)) add(label ? `${label}: ${words(k).toLowerCase()}` : words(k), v);
      return;
    }
    const name = nameOf(label, value);
    facts.push({
      label: name ? label.replace(/ id$/i, "") : label,
      value: name ?? (typeof value === "boolean" ? (value ? "Yes" : "No") : String(value)),
    });
  };
  add("", args);
  for (const f of facts) {
    const was = change?.was?.[f.label];
    f.value = `${was === undefined ? "" : `${was} to `}${dated(f.value)}`;
  }
  if (change?.effect) facts.push({ label: "What changes", value: change.effect });
  // A tool that adds unless told to replace only takes something away when told to.
  const asks = "replace" in ((tool.inputSchema?.properties as object | undefined) ?? {});
  return { title: change?.title ?? tool.title, destructive: tool.destructive && (!asks || args.replace === true), facts };
}
