"use client";

/** The cards on the goals map: an objective, a goal under it, and a goal stepped back. */

import Link from "next/link";
import { Badge } from "@/components/ui";
import { AssignedBadge } from "@/features/assigned-goals";
import { TIER_LABELS, tierTone } from "@/features/goal-tiers";
import { goalReadiness, readinessHint, readinessShortLabel } from "@/features/goal-widgets";
import { isContextComplete } from "@/features/goal-context";
import { ASSIGNED_ROOT_ID, GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { cn } from "@/lib/cn";
import { goalTitle, standsLine } from "./goal-copy";

const CARD =
  "absolute flex flex-col justify-center overflow-hidden rounded-[16px] bg-card text-left transition-colors hover:bg-card-alt";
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
 */
export function ObjectiveCard({ row, pressed, onToggle, addHref, style, className, fly = true }) {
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
        <span className="line-clamp-2 min-w-0 text-[13.5px] font-extrabold leading-[1.3] tracking-[-0.01em] text-fg">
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
        <span className="truncate" title={n > 0 ? `${rollup.label}: ${rollup.description}` : undefined}>
          {n === 0
            ? "No goals under it yet"
            : `${n} goal${n === 1 ? "" : "s"}${rollup.pct != null ? `, ${rollup.pct}% logged` : ""}`}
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

/** A goal's status, and its tier once it has one. */
export function GoalTags({ item }) {
  const { status, invalidSpec } = item;
  const readiness = readinessOf(item);
  return (
    <>
      <Tag tone={invalidSpec ? "peach" : status.tone} title={status.description}>
        {invalidSpec ? "Tracker data invalid" : (readiness && readinessShortLabel(readiness)) || status.label}
      </Tag>
      {status.tier ? <Tag tone={tierTone(status.tier)}>{TIER_LABELS[status.tier]}</Tag> : null}
    </>
  );
}

/** A goal the agent's answer isn't about: its title and status in one small row. */
export function MiniGoalCard({ item, href, style }) {
  const title = goalTitle(item);
  return (
    <Link href={href} data-goal-row={item.goal.id} title={title} style={style} className={cn(CARD, "px-3.5 py-2", REST)}>
      <span className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ background: item.invalidSpec ? "var(--peach-text)" : toneColor(item.status.tone) }}
        />
        <span className="truncate text-[13px] font-bold text-fg">{title}</span>
      </span>
      <span className="truncate pl-4 text-[12px] text-muted-fg">{item.invalidSpec ? "Tracker data invalid" : item.status.label}</span>
    </Link>
  );
}

/** A goal: where it stands in two lines, and its tags. Opens the goal's page. */
export function GoalCard({ item, href, compact = false, style, className, fly = true }) {
  const { goal, status, invalidSpec } = item;
  const title = goalTitle(item);
  const behind = status.status === GOAL_STATUS.BEHIND;
  const stands = standsFor(item);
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
            compact ? "line-clamp-1" : "line-clamp-2",
          )}
        >
          {title}
        </span>
      </span>
      <span
        className={cn("mt-1 text-[12px] leading-[1.4] text-muted-fg", compact ? "line-clamp-1" : "line-clamp-2")}
        title={stands}
      >
        {stands}
      </span>
      <span className="mt-2 flex min-w-0 gap-1">
        <GoalTags item={item} />
      </span>
    </Link>
  );
}
