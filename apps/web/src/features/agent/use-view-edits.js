"use client";

/** What the person can do to the live parts of a view, without the agent. */

import { useRef } from "react";
import { useActiveHubStrict } from "@/features/hubs";
import { apiPost } from "@/lib/api-client";
import { editBlock, replacedAsk } from "./view-edits";

export const fillParts = (hub, blocks) => apiPost("/agent/fill", { hub, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, blocks });

/** The handlers of one part, or undefined for a part that has none. */
export function useViewEdits(content, onEdit) {
  const hub = useActiveHubStrict().id;
  // Two charts may be counted again at once, so each change starts from the newest view.
  const now = useRef(content);
  now.current = content;
  if (!onEdit || !content.request) return undefined;

  const change = (index, patch) => {
    const old = now.current;
    now.current = editBlock(old, index, patch);
    onEdit(old, now.current);
  };
  return (block, index) => {
    if (block.type === "what_if") return { onPace: (per) => change(index, { block: { per }, ask: { per } }) };
    if (block.type !== "explore") return undefined;
    return {
      onForm: (form) => change(index, { block: { form, ask: { ...block.ask, form } }, ask: { form } }),
      /** Counts again. Returns why it couldn't, or null. */
      onAsk: async (ask) => {
        const old = now.current.request.blocks[block.from];
        const patch = replacedAsk(old, ask);
        const asked = Object.fromEntries(Object.entries({ ...old, ...patch }).filter(([, v]) => v !== undefined));
        const r = await fillParts(hub, [asked]);
        const part = r.ok ? r.data.parts[0] : null;
        if (!part) return "That couldn't be counted. The chart is as it was; try again.";
        const [made] = part.blocks;
        change(index, { block: made ? { ...made, problem: undefined } : { ask, problem: part.problem ?? "There is nothing to draw for that." }, ask: patch });
        return null;
      },
    };
  };
}
