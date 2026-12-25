"use client";

import { Card } from "@/components/ui";

/** v1 packets: the frozen markdown, shown as-is. Its download is in the page's header. */
export function PacketLegacy({ packet }) {
  const markdown = packet?.markdown ?? "";
  return (
    <Card className="flex flex-col gap-3 p-5">
      <pre className="whitespace-pre-wrap rounded-[var(--radius-lg)] bg-card-alt p-4 font-sans text-[13px] leading-[1.55] text-fg">{markdown}</pre>
    </Card>
  );
}
