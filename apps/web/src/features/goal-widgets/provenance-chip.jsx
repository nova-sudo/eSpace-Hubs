"use client";

/**
 * F5 — the data-honesty chip (#230).
 *
 * One small badge under an AUTO widget saying what the number is actually
 * made of: how many rows, the window genuinely covered, and how long ago it
 * was fetched. "Partial data" appears only when rows are really missing
 * (Jira's 50-row sample, CI's last-100 builds, GitHub's 30-PR review-comment
 * hydration, an environment that could not be read). Numbers a user can cite
 * in a review without being wrong.
 *
 * The chip is also the app's refresh affordance: SWR keys are constant
 * all year (YTD anchors), so before this there was NO way to refetch
 * short of a full page reload. Clicking revalidates every integration
 * key at once (see refreshIntegrationData) — global on purpose, since
 * sibling tiles share the same underlying fetches.
 */

import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Badge, absoluteTime, asOfLabel, clockTime, relativeAgo } from "@/components/ui";
import { refreshIntegrationData, useProviderActivity } from "@/features/integrations";
import { providersForSource } from "./use-source-live-status";

const UNIT_WORDS = {
  MRs: ["merged PR", "merged PRs"],
  tickets: ["ticket", "tickets"],
  builds: ["build", "builds"],
  deploys: ["deploy", "deploys"],
};

/** Are rows missing from this number, rather than just out of its sight? */
export function isPartial(provenance) {
  return Boolean(provenance?.truncated && !provenance.complete);
}

/**
 * Same words as <LiveValue> for the same situation: "as of 10:42, updating…"
 * while a refresh runs, "rate limited until 11:05" / "last refresh failed" when the
 * number on screen is last-known, "updated 5 min ago" otherwise.
 */
export function ProvenanceChip({ provenance, source }) {
  const [busy, setBusy] = useState(false);
  const activity = useProviderActivity(providersForSource(source));
  if (!provenance) return null;

  const { sample, unit, window, fetchedAt, error } = provenance;
  const partial = isPartial(provenance);

  async function handleRefresh() {
    if (busy) return;
    setBusy(true);
    try {
      await refreshIntegrationData();
      toast.success("Data refreshed.");
    } catch (err) {
      toast.error(`Refresh failed: ${err?.message || err}`);
    } finally {
      setBusy(false);
    }
  }

  const limitedUntil = provenance.error && activity.rateLimitedUntil ? activity.rateLimitedUntil : null;
  const parts = [];
  if (sample == null) {
    parts.push(error ? (limitedUntil ? "rate limited" : "no data") : "loading");
  } else {
    if (partial) parts.push("Partial data");
    const words = UNIT_WORDS[unit] || [unit, unit];
    parts.push([sample, sample === 1 ? words[0] : words[1]].filter((x) => x != null).join(" "));
  }
  if (window) parts.push(window);
  if (activity.isRefreshing && sample != null) parts.push([asOfLabel(fetchedAt), "updating…"].filter(Boolean).join(", "));
  else if (limitedUntil) parts.push(`rate limited until ${clockTime(limitedUntil)}`);
  else if (error) parts.push("last refresh failed");
  else if (fetchedAt) parts.push(`updated ${relativeAgo(fetchedAt)}`);

  const tooltip = [
    fetchedAt ? `Fetched ${absoluteTime(fetchedAt)}.` : null,
    error
      ? "The last refresh failed, so this is the last number fetched. Click to retry."
      : null,
    error ? null : "Click to refetch all integration data.",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      onClick={handleRefresh}
      title={tooltip}
      aria-label={`Based on ${parts.join(", ")}. Refresh data.`}
      className="inline-flex max-w-full"
    >
      <Badge tone={error || partial ? "lemon" : "neutral"} className="max-w-full">
        <span className="truncate">{parts.join(" · ")}</span>
        <RefreshCw size={11} className={busy ? "motion-safe:animate-spin" : undefined} />
      </Badge>
    </button>
  );
}
