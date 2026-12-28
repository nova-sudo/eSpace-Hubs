"use client";

/**
 * How long each recent pull request waited for its first review, on one time
 * scale. Read in the browser from the same cached threads as the Reviews page;
 * the agent isn't told the numbers.
 */

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Card, Loader, usePieceLink } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { fmtMs, useIntegrations, usePrReviewTiming, useReviewablePrs } from "@/features/integrations";
import { cn } from "@/lib/cn";
import { FOCUS } from "./tones";

const DAYS = 90;
const PAGE = 8;

function Row({ row, longest, onTotal }) {
  const link = useHubLink();
  const { item, isLoading, error, retry } = usePrReviewTiming(row);
  const total = Date.parse(row.mergedAt) - Date.parse(row.createdAt);
  const wait = item?.timing?.ttfr ?? null;
  const reviewers = item?.timing?.reviewers ?? [];
  const known = Number.isFinite(total) && total > 0;
  // A review that came after the merge didn't hold it up for longer than it was open.
  const waited = wait === null ? null : Math.min(wait, known ? total : wait);
  const measure = useCallback((el) => { if (el && known) onTotal(row.id, total); }, [known, onTotal, row.id, total]);
  const share = (ms) => `${Math.max(0.6, (ms / longest) * 100)}%`;
  return (
    <li ref={measure} className="grid items-center gap-x-4 gap-y-1.5 border-t border-line py-3 first:border-0 first:pt-0 last:pb-0 @min-[620px]:grid-cols-[minmax(0,34%)_minmax(0,1fr)_170px]">
      <Link href={link(`/reviews?pr=${encodeURIComponent(row.id)}`)} className={cn("min-w-0 rounded-[4px] text-[13.5px] font-semibold leading-[1.35] underline-offset-2 hover:underline", FOCUS)}>
        <span className="line-clamp-2">{row.title || "No title"}</span>
        <span className="font-mono text-[12px] font-medium text-muted-fg">#{row.number}</span>
      </Link>
      <div aria-hidden="true" className="flex h-5 gap-[2px]">
        {known && item ? (
          waited === null ? (
            <span className="rounded-[4px] bg-track" style={{ width: share(total) }} />
          ) : (
            <>
              <span className="rounded-[4px] bg-ink" style={{ width: share(waited) }} title={`Waited ${fmtMs(waited)}`} />
              {total > waited ? <span className="rounded-[4px] bg-lav shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--lav-ink)_25%,transparent)]" style={{ width: share(total - waited) }} title={`${fmtMs(total - waited)} from review to merge`} /> : null}
            </>
          )
        ) : null}
      </div>
      <div className="text-[13px] leading-[1.4]">
        {item ? (
          <>
            <span className="font-bold tabular-nums">{waited === null ? "No review" : `Waited ${fmtMs(waited)}`}</span>
            {reviewers.length ? <span className="block truncate text-[12.5px] text-muted-fg">{reviewers.slice(0, 2).join(", ")}</span> : null}
          </>
        ) : isLoading ? (
          <Loader size="xs" label="Loading this pull request" />
        ) : error ? (
          <button type="button" onClick={() => void retry()} className={cn("rounded-[4px] text-left text-muted-fg underline underline-offset-2", FOCUS)}>
            Couldn&apos;t load. Try again
          </button>
        ) : (
          <span className="text-muted-fg">No timing</span>
        )}
      </div>
    </li>
  );
}

export function ReviewWaits() {
  const link = useHubLink();
  const { isConnected } = useIntegrations();
  const [since] = useState(() => new Date(Date.now() - DAYS * 86_400_000));
  const { data, isLoading, error } = useReviewablePrs(since);
  const rows = useMemo(() => (data ?? []).filter((r) => r.mergedAt && Date.parse(r.mergedAt) >= since.getTime()), [data, since]);
  const [count, setCount] = useState(PAGE);
  const [totals, setTotals] = useState({});
  const onTotal = useCallback((id, ms) => setTotals((t) => (t[id] === ms ? t : { ...t, [id]: ms })), []);
  const shown = rows.slice(0, count);
  const longest = Math.max(1, ...shown.map((r) => totals[r.id] ?? 0));
  const settings = link("/settings?tab=integrations");
  const toSettings = usePieceLink(settings);

  if (!rows.length) {
    const connected = isConnected("github") || isConnected("gitlab");
    return (
      <Card padding={24} className="flex flex-wrap items-center gap-3 text-[13.5px] text-muted-fg">
        {!connected ? (
          <>
            Connect GitHub or GitLab to see how long reviews take.
            <Button as={Link} href={settings} onClick={toSettings} size="sm" variant="soft">Connect a tool</Button>
          </>
        ) : isLoading ? (
          <Loader label="Loading your pull requests" />
        ) : error ? (
          <span role="alert">Couldn&apos;t load your pull requests. Reload the page to try again.</span>
        ) : (
          `No pull requests merged in the last ${DAYS} days.`
        )}
      </Card>
    );
  }
  return (
    <div className="@container">
      <Card padding={24}>
        <ul aria-label="What the colours mean" className="mb-5 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] text-muted-fg">
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-3 rounded-[4px] bg-ink" />Waiting for the first review</li>
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-3 rounded-[4px] bg-lav shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--lav-ink)_25%,transparent)]" />From review to merge</li>
        </ul>
        <ul>
          {shown.map((r) => (
            <Row key={r.id} row={r} longest={longest} onTotal={onTotal} />
          ))}
        </ul>
        {rows.length > shown.length ? (
          <Button size="sm" variant="soft" className="mt-4 max-sm:h-[44px]" onClick={() => setCount((n) => n + PAGE)}>
            Show {Math.min(PAGE, rows.length - shown.length)} more
          </Button>
        ) : null}
      </Card>
    </div>
  );
}
