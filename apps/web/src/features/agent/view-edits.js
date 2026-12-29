/**
 * Changes the person makes to a view themselves: a filter, a pace, a form.
 * Both what is drawn and what it was asked as change, so pinning it or asking
 * the agent about it means the view as it now is. Pure.
 */

/** `block` replaces fields of the drawn part, `ask` fields of the request behind it. An `ask` field that is undefined goes. */
export function editBlock(content, index, { block = {}, ask = {} }) {
  const { from } = content.blocks[index];
  const blocks = content.blocks.map((b, i) => (i === index ? { ...b, ...block, from } : b));
  if (!content.request) return { ...content, blocks };
  const asked = content.request.blocks.map((b, i) => (i === from ? Object.fromEntries(Object.entries({ ...b, ...ask }).filter(([, v]) => v !== undefined)) : b));
  return { ...content, blocks, request: { ...content.request, blocks: asked } };
}

const NOT_ASKED = new Set(["type", "width", "title"]);

/** A chart's whole question in place of its old one. */
export const replacedAsk = (old, next) => ({ ...Object.fromEntries(Object.keys(old).filter((k) => !NOT_ASKED.has(k)).map((k) => [k, undefined])), ...next });

/** Filled parts put together as a view: `[content, why each missing part is missing]`. */
export function viewFrom({ title, lead, blocks }, parts) {
  return [
    { title, ...(lead ? { lead } : {}), blocks: parts.flatMap((p, from) => p.blocks.map((b) => ({ ...b, from }))), request: { title, ...(lead ? { lead } : {}), blocks } },
    parts.flatMap((p) => (p.problem ? [p.problem] : [])),
  ];
}

const WRITTEN = new Set(["metrics", "table", "facts", "list", "callout", "board", "grid", "timeline"]);
/** Parts whose words and numbers the agent wrote, which don't change by themselves. */
export const hasWritten = (blocks) => blocks.some((b) => WRITTEN.has(b.type));

const VIEWS = 3;

/** The views the agent can still change, newest first, as they were asked for. */
export function viewsFor(pieces, turns) {
  const parts = [...[...pieces].reverse().map((p) => p.part), ...turns.flatMap((t) => t.parts).reverse()];
  const seen = new Map();
  for (const p of parts) if (p?.kind === "view" && p.content.request && !seen.has(p.id)) seen.set(p.id, { id: p.id, ...p.content.request });
  return [...seen.values()].slice(0, VIEWS);
}
