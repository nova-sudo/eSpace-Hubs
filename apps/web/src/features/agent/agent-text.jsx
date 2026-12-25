/**
 * The agent's words: paragraphs, bullet lists, bold and code. Nothing else is
 * turned into markup on purpose. A link or image in the text could carry data
 * out to another site, so those stay plain text; real links come as pages and
 * cards.
 */

import { cn } from "@/lib/cn";

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((piece, i) => {
    if (/^\*\*[^*]+\*\*$/.test(piece)) return <strong key={i} className="font-bold">{piece.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(piece)) return <code key={i} className="font-mono text-[0.92em]">{piece.slice(1, -1)}</code>;
    return piece;
  });
}

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** Lines grouped into paragraphs and lists. */
export function textBlocks(text) {
  const blocks = [];
  for (const line of text.split("\n")) {
    const last = blocks.at(-1);
    if (!line.trim()) {
      if (last) last.closed = true;
    } else if (BULLET.test(line)) {
      const item = line.replace(BULLET, "");
      if (last?.list) last.list.push(item);
      else blocks.push({ list: [item] });
    } else if (last?.lines && !last.closed) last.lines.push(line);
    else blocks.push({ lines: [line.replace(/^#+\s+/, "")] });
  }
  return blocks;
}

export function AgentText({ text, className }) {
  return (
    <div className={cn("flex flex-col gap-3 text-[16px] leading-[1.6] text-fg [overflow-wrap:anywhere]", className)}>
      {textBlocks(text).map((b, i) =>
        b.list ? (
          <ul key={i} className="flex list-disc flex-col gap-1.5 pl-5">
            {b.list.map((item, j) => (
              <li key={j}>{inline(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{inline(b.lines.join(" "))}</p>
        ),
      )}
    </div>
  );
}
