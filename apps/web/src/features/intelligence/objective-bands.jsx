"use client";

/**
 * The board, as outline bands.
 *
 * Every objective is a band, not a card: a full-width header (title,
 * weakest-child status, paced bar, rolled-up percentage) with one row per
 * goal under it, separated by hairlines. Cards in a 3-up grid made twelve
 * goals look like twelve unrelated things; a band says "these four belong to
 * this objective" in the layout itself, and it holds the whole tree on one
 * screen — which is why the board no longer hides behind a disclosure.
 *
 * A row opens the goal's own page, the same place its card on the map leads.
 */

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge, Card, FillStrip, Label, PacedBar } from "@/components/ui";
import { SPEC_KIND_META, SPEC_VARIANTS, specCadence } from "@/features/goal-specs";
import { TIER_LABELS, tierTone } from "@/features/goal-tiers";
import { GOAL_READINESS, readinessShortLabel } from "@/features/goal-widgets";
import { cn } from "@/lib/cn";
import { ASSIGNED_GROUP_LABEL, AssignedBadge } from "@/features/assigned-goals";
import { ASSIGNED_ROOT_ID } from "@espace-devhub/shared/goal-specs";
import { AutoGoalValue } from "./auto-value";
import { cadenceCells, objectiveProgressPercent, worstChildStatus } from "./progress";
import { GOAL_STATUS, goalPath, isNotConnected } from "@/features/goal-inputs";
import { useHubLink } from "@/features/hubs";

/** Only a target that is missed or slipping gets a color; the words say the rest. */
const TARGET_TEXT = { peach: "text-peach-text", lemon: "text-lemon-text" };

function capitalize(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function ObjectiveBands({ groups }) {
  return (
    <div className="flex flex-col gap-2.5">
      {(groups || []).map((group) => (
        <Band key={group.l1.id} group={group} />
      ))}
    </div>
  );
}

function Band({ group }) {
  const percent = objectiveProgressPercent(group.cards);
  const worst = worstChildStatus(group.cards);
  // Goals a manager assigned you sit under a synthetic objective the server
  // titles "Shared goals"; here they read "Assigned to you".
  const assigned = group.l1.id === ASSIGNED_ROOT_ID;
  const title = assigned ? ASSIGNED_GROUP_LABEL : group.l1.title;

  return (
    <Card padding={0}>
      <div className="flex items-center gap-3 bg-card-alt px-4 py-3 sm:px-5">
        <h3
          className="m-0 min-w-0 flex-1 text-[14.5px] leading-[1.35] sm:truncate font-bold tracking-[-0.01em] text-fg"
          title={title}
        >
          {title}
        </h3>
        {assigned ? <AssignedBadge names={group.cards.map((c) => c.goal?.assigned?.byName)} /> : null}
        <span className="flex shrink-0 flex-wrap justify-end gap-1.5 empty:hidden">
          {worst ? <Badge tone={worst.tone}>{worst.label}</Badge> : null}
          {worst?.offTarget > 0 ? <Badge tone="lemon">{worst.offTarget} off target</Badge> : null}
        </span>
        {/* Nothing due by hand (all auto-tracked, or not started): no bar, an
            empty one would read as 0% done. */}
        {percent == null ? null : (
          <>
            <span className="hidden w-[120px] shrink-0 md:block">
              <PacedBar value={percent} expected={100} height={5} />
            </span>
            <span
              className="w-[36px] shrink-0 text-right text-[12px] font-bold tabular-nums text-muted-fg"
              title="Logged so far: of the check-ins due under this objective, how many are logged"
            >
              {percent}%
            </span>
          </>
        )}
      </div>

      {group.cards.map((card) => (
        <GoalRow key={card.goal.id} card={card} />
      ))}
    </Card>
  );
}

function GoalRow({ card }) {
  const link = useHubLink();
  const { goal, spec, health, status } = card;
  const kindLabel = SPEC_KIND_META[spec?.widget]?.label ?? "Goal";
  const cadence = specCadence(spec);
  const kind = cadence && cadence !== "milestone" ? `${kindLabel} · ${capitalize(cadence)}` : kindLabel;
  const cells = cadenceCells(health?.fill);

  return (
    <Link
      href={link(goalPath(goal.id))}
      className="flex w-full items-center gap-3 border-t border-line px-4 py-3 text-left transition-colors hover:bg-card-alt sm:gap-3.5 sm:px-5"
    >
      <Label className="hidden w-[176px] shrink-0 truncate lg:block" title={kind}>
        {kind}
      </Label>

      <span className="min-w-0 flex-1">
        <span
          className="line-clamp-2 text-[14px] font-bold leading-[1.35] text-fg sm:block sm:truncate"
          title={goal?.title}
        >
          {goal?.title || spec?.title || "Untitled goal"}
        </span>
        {status?.target ? (
          <span className={cn("block text-[12px] font-semibold leading-[1.4]", TARGET_TEXT[status.target.tone] ?? "text-muted-fg")}>
            {status.target.line}
          </span>
        ) : null}
      </span>

      <span className="hidden w-[140px] shrink-0 md:block">
        {cells.length > 0 ? <FillStrip cells={cells} size="sm" /> : null}
      </span>

      <span
        className={cn(
          "shrink-0 justify-end text-right text-[13px] font-extrabold tabular-nums text-fg sm:flex sm:w-[92px]",
          hasBadge(card) ? "hidden" : "flex",
        )}
      >
        <GoalRowValue card={card} />
      </span>

      <span className="flex shrink-0 justify-end empty:hidden sm:w-[124px]">
        <GoalRowState card={card} />
      </span>

      <ChevronRight size={15} className="shrink-0 text-muted-fg" aria-hidden="true" />
    </Link>
  );
}

/** Statuses that ask something of the user, so they keep their tint. */
const NEEDS_USER = new Set([GOAL_STATUS.BEHIND, GOAL_STATUS.NOT_LOGGED, GOAL_STATUS.NEEDS_SETUP]);

const WAITS_ON_OTHERS = new Set([
  GOAL_READINESS.PENDING_APPROVAL,
  GOAL_READINESS.DELEGATED,
  GOAL_READINESS.UNTRACKABLE,
]);

/** A phone row has room for one of the two: the badge, or the number. */
const hasBadge = ({ tier, status, health }) =>
  Boolean(tier) ||
  health?.readiness === GOAL_READINESS.REJECTED ||
  WAITS_ON_OTHERS.has(health?.readiness) ||
  NEEDS_USER.has(status?.status);

/**
 * The grade once there is one. Until then, what the goal is waiting for:
 * "Not graded yet" on thirty rows in a row said nothing about any of them.
 */
function GoalRowState({ card }) {
  const { tier, status } = card;
  if (tier) {
    return (
      <span title={`Achievement level: ${TIER_LABELS[tier]}`}>
        <Badge tone={tierTone(tier)}>{TIER_LABELS[tier]}</Badge>
      </span>
    );
  }
  // Waiting on someone else (approval, a judge) is not the user's to set up.
  const readiness = card.health?.readiness;
  if (readiness === GOAL_READINESS.REJECTED) return <Badge tone="peach">{readinessShortLabel(readiness)}</Badge>;
  if (WAITS_ON_OTHERS.has(readiness)) return <Badge tone="neutral">{readinessShortLabel(readiness)}</Badge>;
  if (NEEDS_USER.has(status?.status)) return <Badge tone={status.tone}>{status.label}</Badge>;
  return (
    <span className="hidden text-[12px] text-muted-fg sm:inline" title={isNotConnected(status) ? status.description : undefined}>
      {isNotConnected(status) ? "Not connected" : "Not graded"}
    </span>
  );
}

/**
 * The row's one number: logged of DUE so far — "4/5", never "4/19" (future
 * and pre-tracker windows aren't due). AUTO trackers have no windows, so
 * they show the live value their integration produced.
 */
function GoalRowValue({ card }) {
  const { spec, health, status } = card;
  // An AUTO tracker shows its live value whatever its status word — a graded
  // "Behind" auto goal used to fall through to "—".
  if (!status?.parts && (status?.status === GOAL_STATUS.AUTO || SPEC_KIND_META[spec?.widget]?.variant === SPEC_VARIANTS.AUTO)) {
    return <AutoGoalValue spec={spec} reading={card.reading} />;
  }
  const logged = status?.logged;
  if (logged && logged.due > 0) {
    return (
      <span title={`${logged.done} of the ${logged.due} check-ins due so far are logged`}>
        {logged.done}
        <span className="text-muted-fg">/{logged.due}</span>
      </span>
    );
  }
  if (health?.fill?.hasData) return <span>Logged</span>;
  return <span className="text-muted-fg">—</span>;
}
