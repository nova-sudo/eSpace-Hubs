"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui";
import { downloadMarkdown } from "./download-markdown";
import { dayLabel, readPayload } from "./packet-format";
import { PACKET_TEMPLATES } from "./packet-model";
import { renderPacketMarkdown } from "./render-markdown";

/**
 * @param {(payload: object, filename: string, opts: object) => Promise<{complete: boolean}>} [onExportPdf]
 *        draws the PDF; the page hands it in, since the PDF code lives with Evidence
 */
export function PacketHeader({ packet, onExportPdf }) {
  const [exporting, setExporting] = useState(false);
  const template = PACKET_TEMPLATES.find((t) => t.id === packet?.template);
  const name = packet?.submitter?.displayName || "Unknown";

  const stem = `review-packet-${packet?.id}`;
  const level = packet?.payload?.submitter?.level || packet?.level;
  const sent = packet?.submittedAt ? `Submitted ${dayLabel(packet.submittedAt, true)}` : null;
  // Drawn from the frozen payload, so an older packet's .md has all it holds too.
  const markdown = packet?.payload
    ? () => renderPacketMarkdown(packet.payload, { at: packet.submittedAt })
    : packet?.markdown
      ? () => packet.markdown
      : null;

  async function exportPdf() {
    setExporting(true);
    try {
      const { complete } = await onExportPdf(readPayload(packet.payload), `${stem}.pdf`, { at: packet.submittedAt });
      if (complete) toast.success("PDF downloaded");
      else toast.warning("PDF downloaded, with some letters missing", { description: "The PDF font has Western letters only. The .md file has all of the text." });
    } catch {
      toast.error("Couldn't make the PDF. Try Download .md instead.");
    } finally {
      setExporting(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link");
    }
  }

  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 break-words text-[26px] font-extrabold leading-[1.2] tracking-[-0.03em] text-fg">{name}</h1>
        <p className="m-0 text-[13px] text-muted-fg">
          {[level, packet?.rangeLabel, template?.label, sent].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="soft" className="bg-card" onClick={copyLink}>Copy link</Button>
        {markdown ? (
          <Button variant="soft" className="bg-card" onClick={() => downloadMarkdown(markdown(), stem)}>
            Download .md
          </Button>
        ) : null}
        {packet?.payload && onExportPdf ? (
          <Button variant="soft" className="bg-card" onClick={() => void exportPdf()} disabled={exporting}>
            {exporting ? "Generating…" : "Export PDF"}
          </Button>
        ) : null}
      </div>
    </header>
  );
}
