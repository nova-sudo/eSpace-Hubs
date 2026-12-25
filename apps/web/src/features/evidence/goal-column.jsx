"use client";

/**
 * One goal as a column: how many of its periods were submitted, then every
 * period beneath. A goal read automatically shows its latest reading and the
 * work linked to it instead. Presentation only.
 */

import { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { Badge, Button, Card, ValueSkeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { GOAL_STATUS, cadenceWindowLabel } from "@/features/goal-inputs";
import { SPEC_KIND_META } from "@/features/goal-specs";
import { GoalTierBadge } from "@/features/goal-tiers";
import { evidenceFileUrl } from "@/features/goal-widgets";
import { prEvidenceId } from "@/features/github-links";
import { targetText } from "@/features/review-packet";
import { PeriodRow, starrable } from "./period-row";
import { GAP } from "./reading-gap";

/** Rows shown before "Show all" where columns are stacked and don't scroll. */
const STACKED_ROWS = 3;

/** The number a goal reads right now, honest about a feed that hasn't answered. */
function ReadingValue({ reading }) {
  if (reading?.pending) return <ValueSkeleton className="w-[8ch]" label="Loading the reading" />;
  return reading?.value || "—";
}

export function GoalColumn({ row, goal, rows, filtered, href, openId, onOpen, onDetail, starredIds, onStar, connectHref, fly, className }) {
  const [all, setAll] = useState(false);
  const { counts } = goal;
  const gap = counts.missing > 0;
  // A scorecard's entries belong to its parts, so its own count is always 0.
  const parts = Boolean(row.status?.parts);
  const reason = row.verdict && !row.verdict.awaiting && !row.verdict.pendingSetup ? row.verdict.reasoning : "";
  return (
    <Card
      role="article"
      aria-label={goal.title}
      padding={14}
      data-fly={fly ? "" : undefined}
      className={cn(
        "flex min-w-0 flex-col gap-2.5",
        gap && "outline-2 outline-[var(--spark-peach)]",
        goal.auto ? "lg:min-w-[196px] lg:flex-[1_1_0]" : "sm:col-span-2 lg:min-w-[320px] lg:flex-[2.3_1_0]",
        className,
      )}
    >
      <Header row={row} goal={goal} href={href} starredIds={starredIds} />
      {goal.auto ? <Reading row={row} connectHref={connectHref} /> : null}

      {parts ? (
        <p className="m-0 text-[12.5px] leading-[1.5] text-muted-fg">
          Its parts are logged on the goal&apos;s page.
        </p>
      ) : rows.length ? (
        <>
          <ul
            aria-label={`Submissions for ${goal.title}, newest first`}
            className="-mx-1.5 m-0 flex list-none flex-col gap-1.5 px-1.5 py-0.5 lg:max-h-[820px] lg:overflow-y-auto"
          >
            {rows.map((p, i) => (
              <PeriodRow
                key={p.id}
                period={p}
                open={openId === p.id}
                onToggle={() => onOpen(openId === p.id ? null : p.id)}
                onDetail={() => onDetail(p.id)}
                goalHref={href}
                starredIds={starredIds}
                onStar={onStar}
                className={!all && i >= STACKED_ROWS ? "max-lg:hidden" : undefined}
              />
            ))}
          </ul>
          {rows.length > STACKED_ROWS ? (
            <Button variant="soft" size="lg" className="lg:hidden" onClick={() => setAll((v) => !v)}>
              {all ? "Show fewer" : `Show all ${rows.length} periods`}
            </Button>
          ) : null}
        </>
      ) : null}

      {filtered ? null : (
        <>
          {goal.auto ? <LinkedWork work={goal.work} /> : null}
          {goal.looseFiles.length ? (
            <div className="flex flex-col text-[12.5px]">
              <span className="text-[12px] font-bold text-muted-fg">Files for the whole goal</span>
              {goal.looseFiles.map((f) => (
                <a key={f.id} href={evidenceFileUrl(f.id)} className="link-target min-w-0 font-semibold text-fg hover:underline">
                  <span className="truncate">{f.name}</span>
                </a>
              ))}
            </div>
          ) : null}
          {reason ? (
            <div>
              <div className="text-[12px] font-bold text-muted-fg">Why this grade</div>
              <p className="m-0 break-words text-[12.5px] leading-[1.5] text-fg">{reason}</p>
            </div>
          ) : null}
        </>
      )}

      {!goal.auto && !parts && (gap || counts.sent === 0) ? (
        <FillFooter goal={goal} href={href} setup={row.status?.status === GOAL_STATUS.NEEDS_SETUP} />
      ) : null}
    </Card>
  );
}

function Header({ row, goal, href, starredIds }) {
  const { spec, parentL1, reading, status, target } = row;
  const { counts, auto } = goal;
  const [, many] = cadenceWindowLabel(goal.cadence);
  const starred = goal.periods.filter((p) => starrable(p).some((pr) => starredIds.has(prEvidenceId(pr)))).length;
  const facts = [
    counts.inTime ? `${counts.inTime} on time` : null,
    counts.late ? `${counts.late} late` : null,
    counts.missing ? `${counts.missing} missing` : null,
    counts.unknown ? `${counts.unknown} with no send time` : null,
  ].filter(Boolean);
  const objective = [parentL1?.title, parentL1?.weightage ? `Weight ${parentL1.weightage}%` : null].filter(Boolean).join(", ");
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="m-0 text-[14px] font-extrabold leading-[1.35] text-fg">
            <Link href={href} title={goal.title} className="line-clamp-2 break-words hover:underline">
              {goal.title}
            </Link>
          </h2>
          {objective ? (
            <div className="truncate text-[12px] text-muted-fg" title={objective}>
              {objective}
            </div>
          ) : null}
        </div>
        {status?.parts ? null : auto ? (
          status?.tone === "mint" ? <Check size={20} strokeWidth={3} className="shrink-0 text-fg" aria-hidden="true" /> : null
        ) : (
          <span
            className={cn(
              "shrink-0 whitespace-nowrap text-[22px] font-extrabold leading-[1.1] tracking-[-0.03em] tabular-nums",
              counts.missing > 0 && counts.sent === 0 ? "text-peach-text" : "text-fg",
            )}
          >
            {counts.due ? counts.sentPeriods : counts.sent}{" "}
            {counts.due ? <span className="text-[13px] font-bold tracking-normal text-muted-fg">of {counts.due}</span> : null}
          </span>
        )}
      </div>
      {!auto && counts.due ? (
        <div
          role="img"
          aria-label={`${counts.sentPeriods} of ${counts.due} ${many} submitted`}
          className="mt-2 h-2 overflow-hidden rounded-full bg-track"
        >
          <div
            className={cn("h-full rounded-full", counts.sentPeriods ? "bg-ink" : "bg-[var(--spark-alert)]")}
            style={{ width: `${Math.max(3, (counts.sentPeriods / counts.due) * 100)}%` }}
          />
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12px] text-muted-fg">
        <GoalTierBadge goalId={goal.id} spec={spec} hideUngraded />
        {status ? (
          <Badge tone={status.tone} title={status.reason || status.description}>
            {status.label}
          </Badge>
        ) : null}
        {facts.length ? <span>{facts.join(", ")}</span> : null}
        {starred ? (
          <span className="ml-auto">
            <span className="font-extrabold tabular-nums text-fg">{starred}</span> starred
          </span>
        ) : null}
      </div>
      {!auto ? (
        <p className="m-0 mt-1.5 text-[12px] leading-[1.5] text-muted-fg">
          {targetText(spec) ? `Target ${targetText(spec)}. ` : ""}Now at{" "}
          <span className="font-semibold text-fg">
            <ReadingValue reading={reading} />
          </span>
        </p>
      ) : null}
      <TargetFact target={target} />
    </div>
  );
}

/** Where the number stands: a fact of its own, whatever the logging status says. */
function TargetFact({ target }) {
  if (!target) return null;
  return (
    <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-[1.5] text-muted-fg">
      <Badge tone={target.tone}>{target.label}</Badge>
      <span>{target.line}</span>
    </p>
  );
}

const READING_TONE = {
  mint: "bg-mint text-mint-ink",
  lav: "bg-lav text-lav-ink",
  lemon: "bg-lemon text-lemon-ink",
  peach: "bg-peach text-peach-ink",
};

function Reading({ row, connectHref }) {
  const { spec, reading, status } = row;
  const target = targetText(spec);
  const tone = reading?.gap ? "bg-card-alt text-fg" : (READING_TONE[status?.tone] ?? "bg-sky text-sky-ink");
  return (
    <>
      <div className={cn("rounded-[var(--radius-lg)] px-3 py-2.5", tone)}>
        <div className="text-[12px] font-bold">
          {reading?.gap ? "No reading" : reading?.lastKnown || reading?.saved ? "Last known reading" : "Latest reading"}
        </div>
        <div className="mt-0.5 break-words text-[15px] font-extrabold leading-[1.3]">
          <ReadingValue reading={reading} />
        </div>
      </div>
      <div className="rounded-[var(--radius-lg)] bg-card-alt px-3 py-2.5">
        <div className="text-[13px] font-semibold text-fg">{SPEC_KIND_META[spec.widget]?.label ?? "Tracked"}</div>
        {target ? <div className="text-[12px] text-muted-fg">Target {target}</div> : null}
        <div className="mt-1.5 text-[12px] leading-[1.5] text-muted-fg">
          {reading?.gap === GAP.OPEN
            ? "The number is worked out on the goal's page. Open it once to read it here."
            : status?.missing && !status.missing.partial
              ? "Nothing reads this number until the tool is connected."
              : "Read automatically. Nothing to submit by hand."}
        </div>
        {status?.missing ? (
          <Link href={connectHref} className="link-target text-[12.5px] font-bold text-fg underline">
            Connect {status.missing.label}
          </Link>
        ) : null}
      </div>
    </>
  );
}

const MAX_WORK = 4;

function LinkedWork({ work }) {
  const [all, setAll] = useState(false);
  const items = [
    ...work.prs.map((p) => ({ url: p.url, ref: `!${p.number}`, text: p.title || p.repo })),
    ...work.issues.map((i) => ({ url: i.url, ref: `#${i.number}`, text: i.repo })),
  ];
  if (!items.length) return null;
  return (
    <div>
      <div className="mb-1 text-[12px] font-bold text-muted-fg">Linked work</div>
      {(all ? items : items.slice(0, MAX_WORK)).map((w) => (
        <a
          key={w.url}
          href={w.url}
          target="_blank"
          rel="noreferrer noopener"
          className="flex items-baseline gap-2 border-t border-line py-1.5 hover:underline"
        >
          <span className="shrink-0 font-mono text-[12px] text-muted-fg">{w.ref}</span>
          <span className="line-clamp-2 min-w-0 break-words text-[12.5px] font-semibold leading-[1.35] text-fg">{w.text}</span>
        </a>
      ))}
      {items.length > MAX_WORK ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="link-target text-[12.5px] font-bold text-fg hover:underline">
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      ) : null}
    </div>
  );
}

/** What is owed, in words, and the way to fill it. */
function FillFooter({ goal, href, setup }) {
  const { missing } = goal.counts;
  const [one, many] = cadenceWindowLabel(goal.cadence);
  return (
    <div className="mt-auto flex flex-col gap-2 pt-1">
      <p className={cn("m-0 text-[12.5px] font-semibold", missing ? "text-peach-text" : "text-muted-fg")}>
        {missing ? `Nothing submitted for ${missing} ${missing === 1 ? one : many}.` : "Nothing submitted yet."}
      </p>
      <Button as={Link} href={href} size="lg" variant="soft" className="w-full">
        {setup ? "Open the goal" : missing ? "Fill a missing period" : "Fill a period"}
      </Button>
    </div>
  );
}
