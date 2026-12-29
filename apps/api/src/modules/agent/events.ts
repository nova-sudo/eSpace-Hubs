/**
 * What the agent endpoint streams to the browser: AG-UI events
 * (https://docs.ag-ui.com/concepts/events), one JSON object per SSE `data:`
 * line. Only the events we send are typed here; agent.test.ts checks every
 * one of them against the official @ag-ui/core schemas.
 */

export interface Interrupt {
  id: string;
  reason: string;
  message: string;
  toolCallId: string;
  responseSchema: Record<string, unknown>;
  metadata: { approval: Approval };
}

/** What the person is asked to allow, in words they can check. */
export interface Approval {
  title: string;
  /** It removes or replaces something. */
  destructive: boolean;
  facts: Array<{ label: string; value: string }>;
}

export type AgentEvent =
  | { type: "RUN_STARTED"; threadId: string; runId: string }
  | {
      type: "RUN_FINISHED";
      threadId: string;
      runId: string;
      outcome: { type: "success" } | { type: "interrupt"; interrupts: Interrupt[] };
    }
  | { type: "RUN_ERROR"; message: string; code?: string }
  | { type: "TEXT_MESSAGE_START"; messageId: string; role: "assistant" }
  | { type: "TEXT_MESSAGE_CONTENT"; messageId: string; delta: string }
  | { type: "TEXT_MESSAGE_END"; messageId: string }
  | {
      type: "TOOL_CALL_START";
      toolCallId: string;
      toolCallName: string;
      parentMessageId: string;
      metadata: { title: string };
    }
  | { type: "TOOL_CALL_ARGS"; toolCallId: string; delta: string }
  | { type: "TOOL_CALL_END"; toolCallId: string }
  | {
      type: "TOOL_CALL_RESULT";
      messageId: string;
      toolCallId: string;
      content: string;
      role: "tool";
      /**
       * After a change the person allowed: `failed` when it didn't go through,
       * and why; `undo` when it saved an entry they can delete again. In words for them.
       */
      metadata?: { failed?: string; undo?: { goalId: string; entryId: string; what: string; goal: string } };
    }
  | { type: "ACTIVITY_SNAPSHOT"; messageId: string; activityType: ActivityType; content: Record<string, unknown>; replace: true };

/**
 * The UI the agent can bring forward.
 *   mcp-apps  one of our in-chat cards (the name AG-UI's own MCP Apps middleware uses)
 *   view      a small view the agent described (app-tools.ts `show_view`)
 *   choices   replies to pick from
 *   page      a full page of the website
 *   memory    something remembered about the person, or forgotten; they can undo it
 *   arrange   the page rearranged around the person's goals (arrange.ts); ids only
 */
export type ActivityType = "mcp-apps" | "view" | "choices" | "page" | "arrange" | "memory";

export type Emit = (event: AgentEvent) => void;
