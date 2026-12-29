/**
 * A view's parts filled in: the live ones from the person's data, a card by
 * calling its tool. Used when the agent shows a view (run.ts) and when the
 * page fills one again by itself: a changed filter, or a pinned view (routes.ts).
 */

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { isLive, type LiveAsk, type ViewBlock } from "./app-tools.js";
import type { FilledPart } from "./run.js";
import { resultText, splitShow, type ToolBox } from "./tools.js";

const BROKEN = "This part couldn't be read just now.";

export interface ComposedPart {
  /** What to draw: one part can bring several blocks. Empty when it was left out. */
  blocks: Array<Record<string, unknown>>;
  /** The same for the agent, or why it was left out. */
  words: string | null;
  /** The tool whose card this is. */
  card?: string;
}

export async function compose(
  parts: ViewBlock[],
  { fill, toolBox }: { fill(asks: LiveAsk[]): Promise<Array<FilledPart | string>>; toolBox: ToolBox },
): Promise<ComposedPart[]> {
  const byName = new Map(toolBox.tools.map((t) => [t.name, t]));
  const live = parts.filter(isLive);
  const filled = live.length ? await fill(live).catch(() => live.map(() => BROKEN)) : [];
  return Promise.all(parts.map(async (b, from): Promise<ComposedPart> => {
    const at = `${b.type}${"title" in b && b.title ? ` "${b.title}"` : ""}`;
    const left = (why: string): ComposedPart => ({ blocks: [], words: `Left out ${at}: ${why}` });
    if (isLive(b)) {
      const part = filled[live.indexOf(b)]!;
      if (typeof part === "string") return left(part);
      return {
        blocks: part.blocks.map((x) => ({ ...("title" in b && b.title ? { title: b.title } : {}), ...x, ...(b.width ? { width: b.width } : {}), from })),
        words: `${at} shows:\n${part.words}`,
      };
    }
    if (b.type !== "card") return { blocks: [{ ...b, from }], words: null };
    const tool = byName.get(b.tool);
    if (!tool?.cardUri || tool.needsApproval) return left(`"${b.tool}" has no card to put in a view.`);
    const { args } = splitShow(b.args ?? {});
    const result: CallToolResult | null = await toolBox.call(tool.name, args).catch(() => null);
    if (!result || result.isError) return left(result ? resultText(result) : BROKEN);
    return {
      blocks: [{ type: "card", width: b.width, title: b.title, from, content: { resourceUri: tool.cardUri, title: tool.title, toolInput: args, result } }],
      words: `${at} (${tool.name}) shows:\n${resultText(result)}`,
      card: tool.name,
    };
  }));
}
