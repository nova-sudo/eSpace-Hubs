"use client";

/** The person's packets by date, and what this one changed from the one before. */

import Link from "next/link";
import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { packetChanges } from "./packet-changes";
import { dayLabel, readPayload } from "./packet-format";
import { TIER_SHORT } from "./render-markdown";

const MAX_CHANGES = 6;

const tier = (t) => (t ? (TIER_SHORT[t] ?? t) : "Not graded");
const said = (r) => r || "No reading";

/** Readings of an older packet in today's spelling, so spelling alone is never a change. */
function tidyRows(goals) {
  const [o] = readPayload({ objectives: [{ goals }] }).objectives;
  return o.goals;
}

function changeText(c) {
  if (c.kind === "added") return "New goal";
  if (c.kind === "removed") return "No longer in the packet";
  return c.kind === "grade" ? `Was: ${tier(c.from)}. Now: ${tier(c.to)}` : `Was: ${said(c.from)}. Now: ${said(c.to)}`;
}

export function PacketHistory({ packet, versions, previous, hrefFor }) {
  if (versions.length < 2) return null;
  const changes = previous ? packetChanges(tidyRows(packet.goals ?? []), tidyRows(previous.goals ?? [])) : [];
  const since = previous ? dayLabel(previous.submittedAt, true) : "";
  // Two on one day: the date alone would name this packet as well.
  const sameDay = previous && since === dayLabel(packet.submittedAt, true);
  const shown = changes.slice(0, MAX_CHANGES);
  return (
    <Card className="grid gap-x-10 gap-y-5 md:grid-cols-[minmax(0,1fr)_240px]">
      <section>
        <h2 className="m-0 text-[15px] font-bold text-fg">
          {previous ? `Changed since ${since}${sameDay ? `, ${timeOf(previous.submittedAt)}` : ""}` : "The first packet"}
        </h2>
        {previous && !changes.length ? <p className="m-0 mt-1 text-[13px] text-muted-fg">No reading or grade changed.</p> : null}
        {!previous ? <p className="m-0 mt-1 text-[13px] text-muted-fg">There is no earlier packet to compare it with.</p> : null}
        {shown.length ? (
          <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
            {shown.map((c) => (
              <li key={c.goalId} className="break-words text-[13px] leading-[1.45] text-muted-fg">
                <span className="font-semibold text-fg">{c.title}</span>
                <br />
                {changeText(c)}
              </li>
            ))}
            {changes.length > shown.length ? <li className="text-[12.5px] text-muted-fg">and {changes.length - shown.length} more</li> : null}
          </ul>
        ) : null}
      </section>
      <nav aria-label="Submitted packets">
        <h2 className="m-0 text-[15px] font-bold text-fg">Submitted packets</h2>
        <ul className="m-0 mt-1.5 flex max-h-[116px] list-none flex-col overflow-y-auto p-0">
          {versions.map((v) => {
            const here = v.id === packet.id;
            return (
              <li key={v.id}>
                <Link
                  href={hrefFor(v.id)}
                  aria-current={here ? "page" : undefined}
                  className={cn(
                    "flex min-h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] px-2.5 text-[13px] text-fg",
                    here ? "bg-card-alt font-bold" : "hover:bg-card-alt",
                  )}
                >
                  <span>{dayLabel(v.submittedAt, true)}</span>
                  <span className="text-[12px] font-normal text-muted-fg">{timeOf(v.submittedAt)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </Card>
  );
}

const timeOf = (at) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
