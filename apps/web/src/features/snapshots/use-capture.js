"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useApiOrigin } from "@/features/companion";
import { useProviderActivity } from "@/features/integrations";
import { useSnapshotNow, useSnapshotReadiness } from "./use-snapshots";

/**
 * "Snapshot now" as the page's controls need it: whether a capture would
 * record real numbers, why not when it wouldn't, how fresh the PR data is,
 * and the action itself with its toasts.
 */
export function useCapture() {
  const snapshotNow = useSnapshotNow();
  const readiness = useSnapshotReadiness();
  // How fresh the PR data a capture would record is — the same note every
  // provider-backed number carries.
  const prActivity = useProviderActivity(["github", "gitlab"]);
  const prLive = {
    hasValue: !readiness.noCodeHost && prActivity.latestFetchedAt != null,
    refreshing: prActivity.isRefreshing,
    rateLimitedUntil: prActivity.rateLimitedUntil,
    fetchedAt: prActivity.latestFetchedAt,
    error: readiness.failed ? { message: readiness.reason } : null,
    provider: "your code host",
  };
  const { source, staleHostname } = useApiOrigin();
  // A paired companion whose heartbeat went stale: provider routes 502
  // until it's back, so a capture now would freeze zeros.
  const companionOffline = source === "bundled" && Boolean(staleHostname);
  const canCapture = readiness.ready && !companionOffline;
  const hint = companionOffline
    ? "Companion offline — open the desktop app before capturing."
    : readiness.reason;

  // #239: pending state so "Snapshot now" can't double-fire, with a
  // toast so the click visibly did something.
  const [capturing, setCapturing] = useState(false);
  // The toast's Retry calls this from an OLD render's closure, where
  // `capturing` was false and `canCapture` frozen — so the guard reads
  // refs: one capture in flight at a time, against the live readiness.
  const capturingRef = useRef(false);
  const canCaptureRef = useRef(canCapture);
  useLayoutEffect(() => {
    canCaptureRef.current = canCapture;
  });
  async function capture() {
    if (capturingRef.current || !canCaptureRef.current) return;
    capturingRef.current = true;
    setCapturing(true);
    try {
      const r = await snapshotNow();
      if (r?.ok === false) {
        toast.error(
          `Couldn't save snapshot: ${r.error?.message || "the server didn't respond"}`,
          { action: { label: "Retry", onClick: () => void capture() } },
        );
        return;
      }
      toast.success("Snapshot captured.");
    } catch (err) {
      toast.error(`Couldn't save snapshot: ${err?.message || err}`, {
        action: { label: "Retry", onClick: () => void capture() },
      });
    } finally {
      capturingRef.current = false;
      setCapturing(false);
    }
  }

  return { capture, capturing, disabled: capturing || !canCapture, hint: canCapture ? null : hint, prLive };
}
