"use client";

/**
 * /[hub]/employees/:userId/goals/:goalId — what a report delivered for one goal.
 *
 * The work comes first: the newest piece at the top, then everything they
 * handed in as covers, by month, with late and missing ones in their place.
 * One press opens the file itself beside what the plan asked for.
 *
 * The address holds what is open (?period=, ?file=), so Back closes it and the
 * assistant can link to one file.
 *
 * Data: GET /manager/reports/:userId/goals/:goalId/deliverables.
 */

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button, Card, PageContainer, PageHeader, SegmentedControl } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { EmptyCard } from "../manager-ui";
import { useFetchOnce } from "../use-fetch-once";
import { DeliverableReader } from "./deliverable-reader";
import { Cover, Tile } from "./deliverable-tile";
import {
  byMonth, countLine, day, deliverablesPath, hrefIn, latestOf, needsAttention, openFrom, readable, saidIn, titleOf,
} from "./model";

function Lead({ period, userId, href, firstName }) {
  const said = saidIn(period);
  return (
    <Card padding={14} className="grid items-center gap-5 sm:grid-cols-[280px_minmax(0,1fr)] sm:gap-7">
      <Cover period={period} userId={userId} className="aspect-[4/3]" />
      <div className="flex flex-col items-start gap-2.5 px-2 pb-2 sm:py-3 sm:pr-6">
        <h2 className="text-[20px] font-extrabold leading-[1.25] tracking-[-0.02em] text-fg">{titleOf(period)}</h2>
        <p className="text-[12.5px] text-muted-fg">
          {`The latest from ${firstName}${period.handedInAt ? `, handed in ${day(period.handedInAt)}` : ""}`}
        </p>
        {said ? <p className="line-clamp-4 max-w-[62ch] whitespace-pre-line text-[14px] leading-[1.6] text-fg [overflow-wrap:anywhere]">{said}</p> : null}
        <Button as={Link} href={href} className="mt-1.5">{period.files.length > 0 ? "Open it" : "Read it"}</Button>
      </div>
    </Card>
  );
}

export function ManagerDeliverables({ userId, goalId }) {
  const link = useHubLink();
  const params = useSearchParams();
  const [show, setShow] = useState("all");
  const { loading, data, error } = useFetchOnce(
    userId && goalId ? deliverablesPath(userId, goalId) : null,
  );
  const board = link(`/employees/${encodeURIComponent(userId)}`);
  const here = `${board}/goals/${encodeURIComponent(goalId)}`;

  if (loading || error || !data) {
    return (
      <PageContainer>
        <PageHeader
          title="What they delivered"
          right={<Button as={Link} href={board} variant="ghost" size="sm"><ArrowLeft size={14} /> Goals</Button>}
        />
        <EmptyCard>
          {loading
            ? "Loading their work…"
            : error?.code === "not_found"
              ? "This goal isn't on your team, or it was removed."
              : "Couldn't load this right now. Refresh, or check back in a moment."}
        </EmptyCard>
      </PageContainer>
    );
  }

  const { user, goal, counts } = data;
  const firstName = user.displayName.split(" ")[0];
  const all = readable(data);
  const open = openFrom(all, params);
  const hrefOf = (period, file) => hrefIn(here, period, file);

  if (open) {
    return (
      <PageContainer>
        <DeliverableReader
          {...open}
          periods={all}
          goal={goal}
          userId={userId}
          firstName={firstName}
          backHref={here}
          hrefOf={hrefOf}
        />
      </PageContainer>
    );
  }

  const lead = latestOf(data.periods);
  const attention = all.filter(needsAttention);
  const months = byMonth(show === "attention" ? attention : all);

  return (
    <PageContainer>
      <PageHeader
        crumb={goal.title}
        title={`What ${firstName} delivered`}
        subtitle={all.length > 0 ? countLine(counts) : null}
        right={
          <div className="flex flex-wrap items-center gap-2.5">
            <Button as={Link} href={board} variant="ghost" size="sm"><ArrowLeft size={14} /> Goals</Button>
            {attention.length > 0 ? (
              <SegmentedControl
                as="radiogroup"
                ariaLabel="Show"
                size="sm"
                value={show}
                onChange={setShow}
                options={[
                  { value: "all", label: "Everything" },
                  { value: "attention", label: "Late or missing", count: attention.length },
                ]}
              />
            ) : null}
          </div>
        }
      />
      {all.length === 0 ? (
        <EmptyCard title="Nothing here yet">
          {firstName} hasn&apos;t handed in anything for this goal. Files and notes show up here as soon as they are added.
        </EmptyCard>
      ) : null}
      {lead && show === "all" ? <Lead period={lead} userId={userId} href={hrefOf(lead)} firstName={firstName} /> : null}
      {months.map((m) => (
        <section key={m.name} className="mt-8">
          <h2 className="mb-3 text-[15px] font-bold text-fg">{m.name}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))] gap-3.5">
            {m.periods.map((p) => <Tile key={p.key} period={p} userId={userId} href={hrefOf(p)} />)}
          </div>
        </section>
      ))}
    </PageContainer>
  );
}
