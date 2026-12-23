/**
 * The card's side of the MCP Apps protocol (spec 2026-01-26): JSON-RPC over
 * postMessage with the chat app that renders us. Hand-written because the
 * official client is ~300 KB per card and we use a handful of messages.
 */

export interface HostContext {
  theme?: "light" | "dark";
  locale?: string;
  timeZone?: string;
  safeAreaInsets?: { top: number; right: number; bottom: number; left: number };
  styles?: { variables?: Record<string, string | undefined>; css?: { fonts?: string } };
  [key: string]: unknown;
}

interface HostCapabilities {
  serverTools?: object;
  openLinks?: object;
  message?: object;
  updateModelContext?: object;
}

export interface ToolResult {
  isError?: boolean;
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

/** What the server adds to every result for cards; the model never sees it. */
export interface CardInfo {
  /** The connection may write. Hide write buttons when false. */
  canWrite: boolean;
  /** The connection may approve, grade and assign for the user's reports. */
  canWriteTeam: boolean;
  /** Website origin, for links. */
  appUrl: string | null;
  /** When the result was produced (epoch ms). */
  at: number | null;
}

export class ToolError extends Error {}

type Handlers = {
  onInput(args: Record<string, unknown>): void;
  onResult(result: ToolResult): void;
  onCancelled(reason: string | null): void;
  onContext(ctx: HostContext): void;
};

type Pending = { resolve(v: unknown): void; reject(e: Error): void };

const PROTOCOL = "2026-01-26";
let nextId = 1;
const pending = new Map<number, Pending>();
let capabilities: HostCapabilities = {};
let context: HostContext = {};
const notes: string[] = [];

function post(message: object): void {
  window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
}

function request<T>(method: string, params: object): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    post({ id, method, params });
  });
}

function applyContext(change: HostContext): void {
  context = { ...context, ...change };
  const root = document.documentElement;
  if (change.theme) {
    root.dataset.theme = change.theme;
    root.style.colorScheme = change.theme;
  }
  for (const [k, v] of Object.entries(change.styles?.variables ?? {})) {
    if (v !== undefined) root.style.setProperty(k, v);
  }
  const fonts = change.styles?.css?.fonts;
  if (fonts && !document.getElementById("host-fonts")) {
    const style = document.createElement("style");
    style.id = "host-fonts";
    style.textContent = fonts;
    document.head.append(style);
  }
  const inset = change.safeAreaInsets;
  if (inset) {
    document.body.style.padding = `${inset.top}px ${inset.right}px ${inset.bottom}px ${inset.left}px`;
  }
}

/** Tell the host our height whenever the content changes size. */
function reportSize(): void {
  let last = 0;
  const send = () => {
    const height = Math.ceil(document.body.getBoundingClientRect().height);
    if (height === last) return;
    last = height;
    post({ method: "ui/notifications/size-changed", params: { height } });
  };
  new ResizeObserver(send).observe(document.body);
  send();
}

export async function connect(handlers: Handlers): Promise<void> {
  window.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== window.parent) return;
    const msg = event.data as {
      jsonrpc?: string;
      id?: number | string;
      method?: string;
      params?: Record<string, unknown>;
      result?: unknown;
      error?: { message?: string };
    } | null;
    if (!msg || msg.jsonrpc !== "2.0") return;

    if (!msg.method) {
      const p = pending.get(msg.id as number);
      if (!p) return;
      pending.delete(msg.id as number);
      if (msg.error) p.reject(new Error(msg.error.message || "The chat app refused the request."));
      else p.resolve(msg.result);
      return;
    }
    const params = msg.params ?? {};
    switch (msg.method) {
      case "ui/notifications/tool-input":
        handlers.onInput((params.arguments as Record<string, unknown>) ?? {});
        return;
      case "ui/notifications/tool-result":
        handlers.onResult(params as ToolResult);
        return;
      case "ui/notifications/tool-cancelled":
        handlers.onCancelled(typeof params.reason === "string" ? params.reason : null);
        return;
      case "ui/notifications/host-context-changed":
        applyContext(params as HostContext);
        handlers.onContext(context);
        return;
      case "ping":
      case "ui/resource-teardown":
        post({ id: msg.id, result: {} });
        return;
      default:
        if (msg.id !== undefined) post({ id: msg.id, error: { code: -32601, message: "Method not found" } });
    }
  });

  const init = await request<{ hostCapabilities?: HostCapabilities; hostContext?: HostContext }>("ui/initialize", {
    protocolVersion: PROTOCOL,
    appInfo: { name: "eSpace Hubs", version: "1.0.0" },
    appCapabilities: { availableDisplayModes: ["inline"] },
  });
  capabilities = init.hostCapabilities ?? {};
  applyContext(init.hostContext ?? {});
  handlers.onContext(context);
  post({ method: "ui/notifications/initialized", params: {} });
  reportSize();
}

/** What this chat app lets a card do. */
export const can = {
  callTools: () => capabilities.serverTools !== undefined,
  sendMessage: () => capabilities.message !== undefined,
  openLinks: () => capabilities.openLinks !== undefined,
};

export const hostContext = (): HostContext => context;

const textOf = (r: ToolResult): string => r.content?.find((c) => c.type === "text")?.text ?? "";

/** The tool's data. Our tools send it as JSON text, so the model and the card read the same thing. */
export function readResult<T>(result: ToolResult): T {
  if (result.isError) throw new ToolError(textOf(result) || "Something went wrong. Try again.");
  if (result.structuredContent) return result.structuredContent as T;
  try {
    // Some results say it in words first; the data is always the last text.
    return JSON.parse(result.content?.filter((c) => c.type === "text").at(-1)?.text ?? "") as T;
  } catch {
    throw new ToolError("This result couldn't be shown as a card.");
  }
}

export function readInfo(result: ToolResult): CardInfo {
  const info = (result._meta?.["espace-hubs/card"] ?? {}) as Partial<CardInfo>;
  return { canWrite: info.canWrite ?? true, canWriteTeam: info.canWriteTeam ?? false, appUrl: info.appUrl ?? null, at: info.at ?? null };
}

export function callToolRaw(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  if (!can.callTools()) {
    return Promise.reject(new ToolError("This chat app doesn't let cards save. Ask the assistant to do it instead."));
  }
  return request<ToolResult>("tools/call", { name, arguments: args });
}

/** Call one of our tools and get its data, or throw a ToolError with a readable message. */
export async function callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  return readResult<T>(await callToolRaw(name, args));
}

/** Post a message in the chat as the user, so the assistant carries on from it. */
export async function askAssistant(text: string): Promise<void> {
  const out = await request<{ isError?: boolean }>("ui/message", {
    role: "user",
    content: [{ type: "text", text }],
  });
  if (out?.isError) throw new ToolError("The chat app didn't accept the message.");
}

/**
 * Let the assistant know what happened in the card, without a message in
 * the chat. The host keeps only the latest update, so earlier notes are resent.
 */
export async function tellAssistant(note: string): Promise<void> {
  notes.push(note);
  if (capabilities.updateModelContext === undefined) return;
  try {
    await request("ui/update-model-context", {
      content: [{ type: "text", text: `Done by the user in the eSpace Hubs card:\n${notes.map((n) => `- ${n}`).join("\n")}` }],
    });
  } catch {
    // The save itself worked; the assistant can still read it with a tool.
  }
}

export async function openLink(url: string): Promise<void> {
  await request("ui/open-link", { url });
}
