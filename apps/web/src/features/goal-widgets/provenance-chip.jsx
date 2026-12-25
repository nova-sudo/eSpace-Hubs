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
import Link from "next/link";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Badge, absoluteTime, asOfLabel, clockTime, relativeAgo } from "@/components/ui";
import { CONNECT_PATH, useConnectedProviders } from "@/features/goal-inputs";
import { useHubLink } from "@/features/hubs";
import {
  providersLabel,
  refreshIntegrationData,
  useProviderActivity,
} from "@/features/integrations";
import { isPartial, provenanceParts, readsNothing } from "./provenance-text";
import { providersForSource } from "./use-source-live-status";

/**
 * Same words as <LiveValue> for the same situation: "as of 10:42, updating…"
 * while a refresh runs, "rate limited until 11:05" / "last refresh failed" when the
 * number on screen is last-known, "updated 5 min ago" otherwise.
 */
export function ProvenanceChip({ provenance, source }) {
  const [busy, setBusy] = useState(false);
  const link = useHubLink();
  const providers = providersForSource(source);
  const activity = useProviderActivity(providers);
  // Ticket types need Jira too, but the PRs they are read from come from the
  // code hosts, so those decide whether anything can be read.
  const hosts = providers.length > 1 ? providers.filter((id) => id !== "jira") : providers;
  // Null until the list has loaded: "not connected" waits for the answer.
  const known = useConnectedProviders();
  const connected = !known || hosts.length === 0 || hosts.some((id) => known.has(id));
  if (!provenance) return null;

  const { fetchedAt, error } = provenance;
  const partial = isPartial(provenance);

  if (readsNothing(provenance, { connected })) {
    return (
      <Link href={link(CONNECT_PATH)} className="inline-flex max-w-full rounded-full">
        <Badge tone="neutral" className="max-w-full">
          <span className="truncate">{providersLabel(hosts)} not connected</span>
        </Badge>
      </Link>
    );
  }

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

  const parts = provenanceParts(provenance, {
    refreshing: activity.isRefreshing,
    asOf: asOfLabel(fetchedAt),
    updated: fetchedAt ? relativeAgo(fetchedAt) : null,
    limitedUntil: error && activity.rateLimitedUntil ? clockTime(activity.rateLimitedUntil) : null,
  });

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
