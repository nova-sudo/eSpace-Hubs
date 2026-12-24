"use client";

/** The two packet dialogs: confirm a submit, and read the last submitted packet. */

import Link from "next/link";
import { Button } from "@/components/ui";
import { PacketView } from "@/features/review-packet";
import { EvidenceDialog } from "./evidence-dialog";
import { downloadMarkdown } from "./markdown-export";

/** Readings the export prints when a live-only widget hasn't published on
 *  this device — a packet containing them isn't the record you want frozen. */
export const PLACEHOLDER_READING = "No reading on this device";

export function PacketDialogs({
  confirmOpen,
  onCloseConfirm,
  viewerOpen,
  onCloseViewer,
  onSubmit,
  onRetry,
  submitting,
  manager,
  managerName,
  trackedCount,
  untracked,
  placeholderCount,
  lastPacket,
  packetView,
  submittedFilename,
  hub,
}) {
  const managerLine = managerName
    ? `It goes to ${managerName}.`
    : manager === null
      ? "You don't have a manager assigned yet — ask your admin. The packet is stored and appears to a manager once one is."
      : "It goes to your manager.";
  // Goals that won't carry a verdict in the packet (no tracker at all).
  const totalGoalCount = trackedCount + untracked.length;

  return (
    <>
      <EvidenceDialog
        open={confirmOpen}
        title="Submit this packet?"
        onClose={() => (submitting ? null : onCloseConfirm())}
      >
        <p className="mt-2 text-[13px] leading-[1.6] text-muted-fg">
          This freezes the document exactly as the preview shows it. {managerLine}{" "}
          Resubmitting later creates a newer version — nothing is overwritten.
        </p>
        {untracked.length > 0 ? (
          <div className="mt-3 rounded-[var(--radius-lg)] bg-lemon px-3.5 py-3 text-[13px] leading-[1.5] text-lemon-ink">
            {untracked.length} of your {totalGoalCount} goals aren&apos;t in this packet&apos;s
            verdicts because they have no tracker — they&apos;re listed under &ldquo;Not yet
            tracked&rdquo;. Submit anyway?
          </div>
        ) : null}
        {placeholderCount > 0 ? (
          <div className="mt-3 rounded-[var(--radius-lg)] bg-lemon px-3.5 py-3 text-[13px] leading-[1.5] text-lemon-ink">
            {placeholderCount} goal{placeholderCount === 1 ? "" : "s"} read{" "}
            &ldquo;{PLACEHOLDER_READING}&rdquo;. Open the Goals page once on this device so
            those widgets publish a number, then submit — or submit anyway and the packet
            carries the placeholder.
          </div>
        ) : null}
        <div className="mt-5 flex justify-end gap-2.5">
          <Button variant="soft" onClick={() => onCloseConfirm()} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} disabled={submitting}>
            {submitting
              ? "Submitting…"
              : placeholderCount > 0 || untracked.length > 0
                ? "Submit anyway"
                : "Submit packet"}
          </Button>
        </div>
      </EvidenceDialog>

      <EvidenceDialog
        open={viewerOpen}
        title="Last submitted packet"
        onClose={() => onCloseViewer()}
        wide
      >
        <p className="mt-1 text-[12.5px] text-muted-fg">
          {lastPacket?.submittedAt
            ? `Frozen ${new Date(lastPacket.submittedAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}`
            : ""}
          {lastPacket?.hasManager
            ? ` · visible to ${lastPacket.managerName || "your manager"}`
            : " · no manager assigned yet"}
        </p>
        {packetView.status === "ready" && packetView.packet ? (
          <>
            <div className="mt-3 min-h-0 flex-1 overflow-auto">
              <PacketView packet={packetView.packet} mode="page" />
            </div>
            <div className="mt-4 flex justify-end gap-2.5">
              {packetView.packet.markdown ? (
                <Button
                  variant="soft"
                  onClick={() =>
                    downloadMarkdown(
                      submittedFilename,
                      packetView.packet.markdown,
                    )
                  }
                >
                  Download .md
                </Button>
              ) : null}
              {hub ? (
                <Button variant="soft" as={Link} href={`/${hub.id}/packets/${packetView.packet.id}`}>
                  Open full page
                </Button>
              ) : null}
              <Button onClick={() => onCloseViewer()}>Close</Button>
            </div>
          </>
        ) : packetView.status === "error" ? (
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-[13px] leading-[1.6] text-muted-fg">
              Couldn&apos;t load the packet — {packetView.error}
            </p>
            <div className="flex justify-end gap-2.5">
              <Button variant="soft" onClick={onRetry}>
                Retry
              </Button>
              <Button onClick={() => onCloseViewer()}>Close</Button>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-[13px] leading-[1.6] text-muted-fg">
            {lastPacket?.id ? "Loading the frozen document…" : "Nothing submitted yet."}
          </p>
        )}
      </EvidenceDialog>
    </>
  );
}
