"use client";

/**
 * What a report handed in for one goal, as a part of the agent's answer: the
 * same covers as the deliverables page, which a press opens there.
 */

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { EmptyCard } from "../manager-ui";
import { useFetchOnce } from "../use-fetch-once";
import { Tile } from "./deliverable-tile";
import { countLine, deliverablesPath, hrefIn, readable } from "./model";

/** Two or three rows; the rest is one press away. */
const SHOWN = 8;

export function DeliveredWork({ userId, goalId, goalTitle }) {
  const link = useHubLink();
  const [all, setAll] = useState(false);
  const { loading, data, error, refresh } = useFetchOnce(deliverablesPath(userId, goalId));
  const here = link(`/employees/${encodeURIComponent(userId)}/goals/${encodeURIComponent(goalId)}`);
  // What isn't due yet has nothing to open.
  const periods = data ? readable(data).filter((p) => p.state !== "open") : [];
  const shown = all ? periods : periods.slice(0, SHOWN);

  return (
    <section aria-label={`Handed in for ${goalTitle}`}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 rounded-[8px] bg-bg pr-2">
          <h3 className="text-[15px] font-bold leading-[1.35] text-fg">{goalTitle}</h3>
          {data ? <p className="mt-0.5 text-[13px] text-muted-fg">{countLine(data.counts)}</p> : null}
        </div>
        <Button as={Link} href={here} size="sm" variant="soft" className="max-sm:h-[44px]" aria-label={`Open everything for ${goalTitle}`}>
          Open everything
        </Button>
      </div>
      {loading ? <EmptyCard>Loading their work…</EmptyCard> : null}
      {error ? (
        <EmptyCard>
          <span role="alert">Couldn&apos;t load their work.</span>{" "}
          <Button size="sm" variant="soft" className="ml-2" onClick={refresh}>Try again</Button>
        </EmptyCard>
      ) : null}
      {data && periods.length === 0 ? <EmptyCard>Nothing handed in for this goal yet.</EmptyCard> : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,190px),1fr))] gap-3.5">
        {shown.map((p) => <Tile key={p.key} period={p} userId={userId} href={hrefIn(here, p)} />)}
      </div>
      {periods.length > SHOWN ? (
        <Button size="sm" variant="soft" className="mt-4 max-sm:h-[44px]" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show ${periods.length - SHOWN} more`}
        </Button>
      ) : null}
    </section>
  );
}
