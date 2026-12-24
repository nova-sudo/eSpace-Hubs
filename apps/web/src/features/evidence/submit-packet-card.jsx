"use client";

/** "Submit for review": pick a template, freeze the document, open the last one. */

import { Button, Card } from "@/components/ui";
import { TemplatePicker } from "@/features/review-packet";

export function SubmitPacketCard({
  manager,
  managerName,
  lastPacket,
  template,
  setTemplate,
  payload,
  submitting,
  onSubmit,
  onView,
}) {
  return (
    <Card data-fly tone="sky" className="flex flex-col gap-3">
      <div className="text-[14px] font-bold">Submit for review</div>
      <p className="text-[13px] leading-[1.5] opacity-85">
        Freezes the document as it stands into a review packet{" "}
        {managerName ? `${managerName} reads` : "your manager reads"}. Resubmitting creates a
        newer version.
      </p>
      {manager === null && !lastPacket?.hasManager ? (
        <p className="text-[12.5px] leading-[1.5] opacity-85">
          You don&apos;t have a manager assigned yet — ask your admin. The packet is kept
          until one is.
        </p>
      ) : null}
      <TemplatePicker value={template} onChange={setTemplate} payload={payload} />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={onSubmit}
          disabled={submitting}
        >
          {submitting ? "Submitting…" : "Submit packet"}
        </Button>
        {lastPacket?.submittedAt ? (
          <Button
            size="sm"
            variant="soft"
            onClick={onView}
          >
            View last submitted packet
          </Button>
        ) : null}
      </div>
      {lastPacket?.submittedAt ? (
        <div className="text-[12px] opacity-75">
          Last submitted{" "}
          {new Date(lastPacket.submittedAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })}
          {lastPacket.hasManager
            ? ` · ${lastPacket.managerName || managerName || "your manager"} can see it`
            : " · no manager assigned yet"}
        </div>
      ) : null}
    </Card>
  );
}
