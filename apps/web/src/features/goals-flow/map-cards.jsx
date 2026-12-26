"use client";

/** The cards on the goals map: an objective and a goal under it. */

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui";
import { AssignedBadge } from "@/features/assigned-goals";
import { TIER_LABELS, tierTone } from "@/features/goal-tiers";
import { goalReadiness, readinessHint, readinessShortLabel } from "@/features/goal-widgets";
import { isContextComplete } from "@/features/goal-context";
import { isNotConnected } from "@/features/goal-inputs";
import { ASSIGNED_ROOT_ID, GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { cn } from "@/lib/cn";
import { goalTitle, standsLine, targetSentence } from "./goal-copy";
import { foldId, isShortOfTarget } from "./map-rows";

const CARD =
  "absolute flex flex-col [justify-content:safe_center] [&>*]:shrink-0 overflow-hidden rounded-[16px] bg-card text-left transition-colors hover:bg-card-alt";
const REST = "shadow-[var(--shadow-card)]";

export const toneColor = (tone) => (tone && tone !== "neutral" ? `var(--${tone}-text)` : "var(--muted-fg)");

/** A small tag; two of them fit side by side on the narrowest card. */
function Tag({ tone, title, children }) {
  return (
    <Badge tone={tone} title={title} className="min-w-0 px-2 py-0.5 text-[11px]">
      <span className="truncate">{children}</span>
    </Badge>
  );
}

/**
 * An objective. Pressing it narrows the map to its goals; pressing it again
 * brings the rest back. With no goals under it, it leads to where they are added.
 * `holds`: its goals are put away in it, one small bar each in the goal's colour.
 */
export function ObjectiveCard({ row, pressed, onToggle, addHref, roomy = false, holds = false, style, className, fly = true }) {
  const { l1, l2s, rollup } = row;
  const shared = l1.id === ASSIGNED_ROOT_ID;
  const title = l1.title || "(untitled)";
  const n = l2s.length;
  const props = {
    title,
    style,
    "data-objective": l1.id,
    ...(fly ? { "data-fly": "" } : {}),
    className: cn(CARD, "px-3.5 py-3", pressed ? "ring-2 ring-ink" : REST, className),
  };
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className={cn("min-w-0 text-[13.5px] font-extrabold leading-[1.3] tracking-[-0.01em] text-fg", !roomy && "line-clamp-2")}>
          {title}
        </span>
        {/* Assigned (shared) goals weigh nothing in the owner's cycle. */}
        {!shared && l1.weightage != null ? (
          <span className="shrink-0 text-[13.5px] font-extrabold tabular-nums leading-[1.3] text-fg">
            {l1.weightage}%
          </span>
        ) : null}
      </span>
      <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] leading-[1.4] text-muted-fg">
        {shared ? <AssignedBadge names={l2s.map((x) => x.goal?.assigned?.byName)} /> : null}
        <span className={cn("min-w-0", !roomy && (holds ? "line-clamp-1" : "line-clamp-2"))} title={n > 0 ? `${rollup.label}: ${rollup.description}` : undefined}>
          {n === 0
            ? "No goals under it yet"
            : `${n} goal${n === 1 ? "" : "s"}${rollup.pct != null ? `, ${rollup.pct}% logged` : ""}${rollup.offTarget > 0 ? `, ${rollup.offTarget} off target` : ""}`}
        </span>
      </span>
      <span aria-hidden="true" className={cn("grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]", holds ? "opacity-100 [grid-template-rows:1fr]" : "opacity-0 [grid-template-rows:0fr]")}>
        <span className="flex min-h-0 gap-[5px] overflow-hidden">
          {l2s.slice(0, 7).map(({ goal, status, invalidSpec }) => (
            <span key={goal.id} className="mt-[7px] h-2 w-[22px] rounded-full" style={{ background: invalidSpec ? "var(--peach-text)" : toneColor(status.tone) }} />
          ))}
        </span>
      </span>
    </>
  );
  if (n === 0) {
    return (
      <Link href={addHref} {...props}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" aria-pressed={pressed} onClick={() => onToggle(l1.id)} {...props}>
      {body}
    </button>
  );
}

function readinessOf({ spec, status }) {
  return status.status === GOAL_STATUS.NEEDS_SETUP ? goalReadiness(spec, isContextComplete(spec)) : null;
}

/** Where a goal stands, in the words every goal card uses. */
export function standsFor(item) {
  const readiness = readinessOf(item);
  return standsLine(item, { hint: readiness ? readinessHint(readiness) : "", reading: item.reading });
}

/** A goal's status, its number when that is off its target, and its tier once it has one. */
export function GoalTags({ item }) {
  const { status, invalidSpec } = item;
  const readiness = readinessOf(item);
  return (
    <>
      <Tag tone={invalidSpec ? "peach" : status.tone} title={status.description}>
        {invalidSpec ? "Tracker data invalid" : (readiness && readinessShortLabel(readiness)) || status.label}
      </Tag>
      {isShortOfTarget(status) ? <Tag tone={status.target.tone} title={status.target.line}>{status.target.label}</Tag> : null}
      {status.tier ? <Tag tone={tierTone(status.tier)}>{TIER_LABELS[status.tier]}</Tag> : null}
    </>
  );
}

/** What only repeats the tag under it: a goal without a tracker, or one that measures itself and has no number yet. */
const saysNothing = ({ spec, status, reading, invalidSpec }) =>
  (!spec && !invalidSpec) || (status.auto && !status.target && (reading?.cumulative ?? reading?.weekContribution) == null);

/**
 * A goal: where it stands in two lines, and its tags. Opens the goal's page.
 * `roomy`: the map has made its cards taller for larger text, so nothing is cut.
 */
export function GoalCard({ item, href, compact = false, roomy = false, style, className, fly = true }) {
  const { goal, status, invalidSpec } = item;
  const title = goalTitle(item);
  const behind = status.status === GOAL_STATUS.BEHIND;
  // One line has room for one fact: the number, as the tag already says the logging is fine.
  const number = compact && !status.owed ? targetSentence(status) : null;
  const stands = saysNothing(item) ? null : number || standsFor(item);
  return (
    <Link
      href={href}
      data-goal-row={goal.id}
      data-owner={goal.parentL1Id}
      {...(fly ? { "data-fly": "" } : {})}
      title={title}
      style={style}
      className={cn(CARD, "px-3.5 py-2.5", behind ? "ring-2 ring-[var(--spark-alert)]" : REST, className)}
    >
      <span className="flex min-w-0 items-start gap-2">
        <span
          aria-hidden="true"
          className="mt-[5px] h-2 w-2 shrink-0 rounded-full"
          style={{ background: invalidSpec ? "var(--peach-text)" : toneColor(status.tone) }}
        />
        <span
          className={cn(
            "min-w-0 text-[13.5px] font-extrabold leading-[1.3] tracking-[-0.01em] text-fg",
            !roomy && (compact ? "line-clamp-2" : "line-clamp-3"),
          )}
        >
          {title}
        </span>
      </span>
      {stands ? (
        <span
          className={cn("mt-1 text-[12px] leading-[1.4] text-muted-fg", !roomy && (compact ? "line-clamp-1" : "line-clamp-2"))}
          title={stands}
        >
          {stands}
        </span>
      ) : null}
      <span className={cn("mt-2 flex min-w-0 gap-1", roomy && "flex-wrap")}>
        <GoalTags item={item} />
      </span>
    </Link>
  );
}

/** "3 on target, 1 behind target", of the ones that have a number. */
function verdicts(items) {
  const n = new Map();
  for (const { status } of items) if (status.target?.label) n.set(status.target.label, (n.get(status.target.label) ?? 0) + 1);
  return [...n].map(([label, count]) => `${count} ${label.toLowerCase()}`).join(", ");
}

/** The goals of an objective that measure themselves, in one card that opens. */
export function AutoCard({ objectiveId, items, open, onToggle, style, className, fly = true }) {
  const off = items.filter((x) => isNotConnected(x.status)).length;
  const n = items.length;
  const line =
    off === n ? "Nothing reads them until you connect your tools." : verdicts(items) || (off > 0 ? `${off} not connected.` : "Measured from your tools. Nothing to log.");
  return (
    <button
      type="button"
      data-fold={foldId(objectiveId)}
      data-owner={objectiveId}
      {...(fly ? { "data-fly": "" } : {})}
      aria-expanded={open}
      onClick={() => onToggle(objectiveId)}
      style={style}
      className={cn(CARD, REST, "px-3.5 py-2.5", className)}
    >
      <span className="text-[13.5px] font-extrabold leading-[1.3] tracking-[-0.01em] text-fg">
        {off === n ? `${n} goals not connected` : `${n} auto-tracked goals`}
      </span>
      <span className="mt-1 line-clamp-2 text-[12px] leading-[1.4] text-muted-fg" title={line}>{line}</span>
      <span className="mt-2 flex items-center gap-1 text-[12px] font-bold text-fg">
        {open ? "Hide them" : "Show them"}
        <ChevronDown size={14} aria-hidden="true" className={cn("transition-transform motion-reduce:transition-none", open && "rotate-180")} />
      </span>
    </button>
  );
}
