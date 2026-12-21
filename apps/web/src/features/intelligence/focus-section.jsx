"use client";

/**
 * The focus block — the point of the page.
 *
 * `queue` comes from useGoalHealth() already severity-sorted, so queue[0] IS
 * the top priority: it gets the full-width hero (status, signal, cadence
 * strip, the grader's reasoning, one ink action). Everything after it is a
 * single tinted line — lemon for "you haven't logged this", peach for
 * "you're behind on this" — because a second goal explained at hero size
 * stops being a priority and starts being a list.
 *
 * ONE fill modal for the whole block, owned here (not by the hero): logging
 * the first entry re-derives the queue, the hero re-keys to the next goal,
 * and a modal owned by the hero vanished mid-task. The open card is held by
 * value, so it survives the queue reordering underneath it.
 *
 * Presentation only; each card is pre-derived upstream.
 */

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Card } from "@/components/ui";
import { readinessShortLabel, GoalWidgetModal, GOAL_READINESS } from "@/features/goal-widgets";
import { specCadence } from "@/features/goal-specs";
import { cadenceWindowLabel, GOAL_STATUS } from "@/features/goal-inputs";
import { cn } from "@/lib/cn";
import { FocusHero } from "./focus-hero";

function capitalize(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/**
 * Peach for Behind (and a goal sent back), lemon for everything else in the
 * queue — the shared status's own tint, so a row can never disagree with the
 * hero above it or with the Goals page.
 */
export function queueRowTone(card) {
  if (card?.health?.readiness === GOAL_READINESS.REJECTED) return "peach";
  return card?.status?.status === GOAL_STATUS.BEHIND ? "peach" : "lemon";
}

/** One-line reason for a queue row, in the goal's own cadence terms. */
export function queueRowLine(card) {
  const { health, spec, tier, status } = card;
  if (health?.readiness === GOAL_READINESS.REJECTED) return "Changes requested";
  if (status?.status === GOAL_STATUS.NEEDS_SETUP) {
    return readinessShortLabel(health?.readiness) || status.label;
  }
  const cadence = specCadence(spec);
  const [periodNoun] = cadenceWindowLabel(cadence);
  if (status?.status === GOAL_STATUS.BEHIND) {
    return [status.label, status.reason].filter(Boolean).join(" · ");
  }
  if (status?.status === GOAL_STATUS.NOT_LOGGED) {
    return cadence ? `Not logged · ${capitalize(cadence)}` : "Not logged";
  }
  if (tier === "not_achieved") return "Graded Not achieved";
  // On pace, but this period still wants its entry — a chore, not a slip.
  if (health?.needsFill) return `${status?.label ?? "On pace"} · this ${periodNoun} not logged yet`;
  return status?.label ?? "Needs attention";
}

/**
 * `aside` (the snapshot nudge, manager notes) rides in the right-hand column
 * with the rest of the queue. From xl up the hero and that column sit side by
 * side (3 : 2); below xl they stack. The column is `empty:hidden`, so when
 * nothing else needs the user the hero simply takes the full width.
 */
export function FocusSection({ queue, total, aside = null }) {
  // The card whose widget is open in the modal — held by value so a queue
  // reorder (the usual result of filling it) can't close it under the user.
  const [active, setActive] = useState(null);

  const hasQueue = Array.isArray(queue) && queue.length > 0;
  const [lead, ...rest] = hasQueue ? queue : [];
  return (
    <>
      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-start xl:gap-4">
        <div className="min-w-0 xl:flex-[3]">
          {hasQueue ? (
            <FocusHero key={lead.goal.id} card={lead} onOpen={() => setActive(lead)} />
          ) : (
            <AllCaughtUp total={total} />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2.5 empty:hidden xl:flex-[2]">
          {rest.map((card) => (
            <QueueRow key={card.goal.id} card={card} onOpen={() => setActive(card)} />
          ))}
          {aside}
        </div>
      </div>

      {hasQueue ? (
        <GoalWidgetModal
          open={!!active}
          onClose={() => setActive(null)}
          spec={active?.spec}
          goal={active?.goal}
        />
      ) : null}
    </>
  );
}

/** A queue row opens the same in-place modal the hero does — no detour to /goals. */
function QueueRow({ card, onOpen }) {
  const tone = queueRowTone(card);
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-center gap-3 rounded-[var(--radius-lg)] px-4 py-3 text-left transition-opacity hover:opacity-90",
        tone === "peach" ? "bg-peach text-peach-ink" : "bg-lemon text-lemon-ink",
      )}
    >
      {/* The title is what tells one row from the next: it wraps, the reason
          goes under it when they don't fit side by side. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-[14px] font-bold leading-[1.35]">{card.goal.title}</span>
        <span className="text-[12px] font-semibold">{queueRowLine(card)}</span>
      </span>
      <ChevronRight size={15} className="shrink-0 opacity-70" aria-hidden="true" />
    </button>
  );
}

/**
 * Shown when the attention queue is empty. The queue holds every goal that
 * is sent back, graded Not achieved, gone quiet, behind target, never logged
 * or awaiting setup — so "empty" means exactly this, no more.
 */
function AllCaughtUp({ total }) {
  return (
    <Card tone="mint" padding={30} className="text-center">
      <div className="text-[22px] font-extrabold tracking-[-0.02em] text-mint-ink">All caught up.</div>
      <div className="mx-auto mt-2 max-w-[400px] text-[13.5px] leading-[1.5] text-mint-ink">
        Every one of your {total} goal{total === 1 ? "" : "s"} is logged for its current period and
        none is graded below Achieved. Nothing needs you right now.
      </div>
    </Card>
  );
}
