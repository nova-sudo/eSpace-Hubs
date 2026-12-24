"use client";

import { Badge, Button, Card, Label } from "@/components/ui";
import { SnapshotNow } from "./snapshot-now";

/** A state's one card, in the middle of the space under the title. */
function Centered({ children }) {
  return (
    <div className="flex min-h-[calc(100dvh-var(--header-height)-300px)] items-center justify-center">
      <Card data-fly className="w-full max-w-[600px] px-6 py-10 text-center sm:px-10">
        {children}
      </Card>
    </div>
  );
}

/** A new account: nothing captured yet. */
export function StartingState({ capture }) {
  return (
    <Centered>
      <Label>No snapshots yet</Label>
      <h2 className="mx-auto mt-3 max-w-[520px] text-[18px] font-bold tracking-[-0.01em] text-fg">
        Capture your first snapshot to start building a trend.
      </h2>
      <p className="mx-auto mt-2 max-w-[480px] text-[13px] leading-[1.5] text-muted-fg">
        A snapshot freezes your headline metrics for one week. Completed weeks are captured for you when you open the
        dashboard; Snapshot now records the current week as it stands.
      </p>
      <div className="mt-6">
        <SnapshotNow capture={capture} centered />
      </div>
    </Centered>
  );
}

/** The history didn't load. */
export function LoadFailed({ error, loading, onRetry }) {
  return (
    <Centered>
      <div role="alert">
        <Badge tone="peach">Error</Badge>
        <h2 className="mt-3 text-[18px] font-bold tracking-[-0.01em] text-peach-text">Couldn&apos;t load snapshots</h2>
        <p className="mt-2 text-[13px] leading-[1.5] text-muted-fg">
          {error?.message || "The server didn't respond. Check your connection and try again."}
        </p>
      </div>
      <Button size="lg" className="mt-5" onClick={() => void onRetry()} disabled={loading}>
        {loading ? "Retrying…" : "Retry"}
      </Button>
    </Centered>
  );
}
