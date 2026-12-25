"use client";

/**
 * Focus — the split master/detail view: an index rail of every goal, grouped
 * under its objective, and the selected goal in full on the right. The rail
 * scrolls on its own and stays in view, so forty goals don't push the page
 * down past the one you picked. On a phone the rail is a single picker.
 *
 * The detail pane does NOT reimplement widget content. It mounts the same
 * `<GoalWidget>` + `<GoalTierLadder>` every other surface uses, so filling a
 * window here is the same code path (and the same validation, locks and
 * grading) as filling it anywhere else. This file owns layout and selection
 * only.
 */

import { useEffect, useRef } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { Badge, Button, Card, Label } from "@/components/ui";
import { GoalTierBadge, GoalTierLadder, TIER_LABELS } from "@/features/goal-tiers";
import {
  GoalWidget,
  goalReadiness,
  readinessHint,
  readinessShortLabel,
} from "@/features/goal-widgets";
import { SPEC_KIND_META, SPEC_VARIANTS, specCadence } from "@/features/goal-specs";
import { useIsContextComplete } from "@/features/goal-context";
import { cn } from "@/lib/cn";
import { humanizeKind } from "./flow-row-meta";
import { targetSentence } from "./goal-copy";
import { tierDotColor } from "./goal-status";
import { WindowStrip } from "./window-strip";
import { ASSIGNED_ROOT_ID } from "@espace-devhub/shared/goal-specs";
import { AssignedBadge } from "@/features/assigned-goals";

export function FocusView({
  rows,
  selected,
  selectedId,
  onSelect,
  collapsedIds,
  onToggleGroup,
  focusedId,
  registerRow,
  density = "comfortable",
  onClassify,
}) {
  const compact = density === "dense";
  const detailRef = useRef(null);
  const railRef = useRef(null);
  const shownId = useRef(selectedId);
  // Picking a goal while scrolled into another one's detail left you halfway
  // down the new one. Bring its top back when it is off screen.
  useEffect(() => {
    if (shownId.current === selectedId) return;
    shownId.current = selectedId;
    const el = detailRef.current;
    if (el && el.getBoundingClientRect().top < 72) el.scrollIntoView({ block: "start" });
  }, [selectedId]);

  // Keep the picked row visible inside the rail, without moving the page.
  useEffect(() => {
    const rail = railRef.current;
    const row = rail?.querySelector('[aria-current="true"]');
    if (!row) return;
    const r = rail.getBoundingClientRect();
    const b = row.getBoundingClientRect();
    if (b.top < r.top || b.bottom > r.bottom) rail.scrollTop += b.top - r.top - r.height / 3;
  }, [selectedId]);

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
      <GoalPicker rows={rows} selectedId={selectedId} onSelect={onSelect} />
      <div
        ref={railRef}
        className="sticky top-[84px] hidden max-h-[calc(100dvh-100px)] flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-[var(--radius-xl)] bg-card p-2.5 shadow-[var(--shadow-card)] lg:flex"
      >
        {rows.map((row) => {
          const collapsed = collapsedIds.has(row.l1.id);
          return (
            <div key={row.l1.id} className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => onToggleGroup(row.l1.id)}
                aria-expanded={!collapsed}
                className="flex items-center gap-2 rounded-[var(--radius-md)] px-2.5 pb-1 pt-2.5 text-left"
              >
                <Label className="min-w-0 flex-1 truncate" title={row.l1.title || "Untitled objective"}>
                  {row.l1.title || "Untitled objective"}
                </Label>
                {row.l1.id === ASSIGNED_ROOT_ID ? (
                  <AssignedBadge names={row.l2s.map((x) => x.goal?.assigned?.byName)} />
                ) : null}
                <ChevronDown
                  size={13}
                  className={cn(
                    "shrink-0 text-muted-fg transition-transform",
                    collapsed ? "-rotate-90" : "",
                  )}
                />
              </button>

              {collapsed
                ? null
                : row.l2s.map((it) => {
                    const on = it.goal.id === selectedId;
                    return (
                      <button
                        key={it.goal.id}
                        type="button"
                        data-goal-row={it.goal.id}
                        ref={(el) => registerRow(it.goal.id, el)}
                        tabIndex={focusedId === it.goal.id ? 0 : -1}
                        aria-current={on ? "true" : undefined}
                        onClick={() => onSelect(it.goal.id)}
                        className={cn(
                          "flex items-start gap-2.5 rounded-[var(--radius-md)] px-2.5 text-left hover:bg-card-alt",
                          compact ? "py-1.5" : "py-2",
                          on ? "bg-card-alt" : "",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className="mt-[5px] h-2 w-2 shrink-0 rounded-full"
                          style={{ background: tierDotColor(it.status.tier) }}
                        />
                        <span
                          className={cn(
                            "line-clamp-2 min-w-0 flex-1 text-[12.5px] leading-[1.4]",
                            on ? "font-bold text-fg" : "font-medium text-muted-fg",
                          )}
                          title={`${goalName(it)} · ${tierName(it.status.tier)}`}
                        >
                          {goalName(it)}
                          <span className="sr-only">, {tierName(it.status.tier)}</span>
                        </span>
                      </button>
                    );
                  })}
            </div>
          );
        })}
      </div>

      {selected ? (
        <div ref={detailRef} id="goal-detail" className="min-w-0 scroll-mt-[148px] lg:scroll-mt-[84px]">
          <GoalDetail item={selected} compact={compact} onClassify={onClassify} />
        </div>
      ) : (
        <Card padding={24} className="text-[13px] text-muted-fg">
          Select a goal from the list to see it in full.
        </Card>
      )}
    </div>
  );
}

const goalName = (it) => it.goal.title || it.spec?.title || "(untitled)";
const tierName = (tier) => (tier ? TIER_LABELS[tier] : "Not graded yet");

/** Every goal in one native picker: the rail on a phone, and the goal page's switcher. */
export function GoalPicker({ rows, selectedId, onSelect, className = "lg:hidden" }) {
  return (
    <label className={cn("relative flex min-w-0 items-center", className)}>
      <span className="sr-only">Goal</span>
      <select
        value={selectedId ?? ""}
        onChange={(e) => onSelect(e.target.value)}
        className="h-11 w-full min-w-0 appearance-none truncate rounded-[var(--radius-lg)] border border-field-line bg-card pl-3.5 pr-10 text-[16px] font-semibold text-fg outline-none focus:ring-2 focus:ring-ink"
      >
        {rows.map((row) => (
          <optgroup key={row.l1.id} label={row.l1.title || "Untitled objective"}>
            {row.l2s.map((it) => (
              <option key={it.goal.id} value={it.goal.id}>
                {goalName(it)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3.5 text-muted-fg" />
    </label>
  );
}

function GoalDetail({ item, compact, onClassify }) {
  const { goal, spec, status, invalidSpec } = item;
  const contextComplete = useIsContextComplete(spec);
  const readiness = goalReadiness(spec, contextComplete);
  const title = goal.title || spec?.title || "(untitled)";
  const cadence = spec ? specCadence(spec) : null;
  // The badge already says "No tracker yet" for a goal without a spec.
  const meta = [spec ? humanizeKind(spec.widget) : null, cadence, goal.parentL1Title]
    .filter(Boolean)
    .join(" · ");
  // The readiness badge is a short state word; the sentence saying what to
  // do sits under the title and points at the tracker below it. (The status
  // badge already says "Needs setup" for these, so only the readiness
  // badge is shown then — two badges saying the same thing is noise.)
  const notReady = readiness !== "ready" && !!spec;
  const hasStepper = !notReady && SPEC_KIND_META[spec?.widget]?.variant === SPEC_VARIANTS.MANUAL;
  const readinessTone =
    readiness === "needs-context" || readiness === "pending-approval" || readiness === "changes-requested"
      ? "lemon"
      : "neutral";

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card padding={compact ? 20 : 24} className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {spec ? <GoalTierBadge goalId={goal.id} spec={spec} /> : null}
          {notReady ? (
            <Badge tone={readinessTone}>{readinessShortLabel(readiness) || "Not ready"}</Badge>
          ) : (
            <span title={status.description}>
              <Badge tone={status.tone}>{status.label}</Badge>
            </span>
          )}
          {!notReady && status.target ? <Badge tone={status.target.tone}>{status.target.label}</Badge> : null}
          {!notReady && status.reason ? (
            <span className="text-[11.5px] font-semibold text-fg">{status.reason}</span>
          ) : null}
          <span className="min-w-0 truncate text-[11.5px] font-semibold text-muted-fg">
            {meta}
          </span>
        </div>

        <h2 className="text-[19px] font-bold leading-[1.25] tracking-[-0.02em] text-fg">
          {title}
        </h2>

        {notReady ? (
          <p className="text-[12.5px] leading-[1.5] text-muted-fg">{readinessHint(readiness)}</p>
        ) : null}

        {!notReady && status.target ? (
          <p className="text-[13px] font-semibold leading-[1.5] text-fg">{targetSentence(status)}</p>
        ) : null}

        {/* A manual tracker shows its own windows, with the way to fill them. */}
        {status.cyc && !hasStepper ? (
          <div className="flex flex-col gap-2 rounded-[var(--radius-lg)] bg-card-alt p-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[12.5px] font-bold text-fg">This cycle</span>
              <span
                className="text-[11.5px] font-semibold tabular-nums text-muted-fg"
                title="Of the windows due so far (ended since this tracker started, plus this one once it's logged), how many are logged or settled"
              >
                {status.logged && status.logged.due > 0
                  ? `${status.logged.done} of ${status.logged.due} due so far logged`
                  : "Nothing due yet"}
              </span>
            </div>
            <WindowStrip goalId={goal.id} cyc={status.cyc} showLabels={!compact} height={15} />
          </div>
        ) : null}
      </Card>

      {spec ? (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
          {/* `bare`: the card above already names the goal — the widget
              doesn't print the title a second time. */}
          <Card padding={20} className="min-w-0">
            <GoalWidget spec={spec} goal={goal} bare />
          </Card>
          <GoalTierLadder spec={spec} rubric={goal.rubric || goal.parentL1Rubric || null} />
        </div>
      ) : invalidSpec ? (
        <Card padding={24} className="flex flex-col items-start gap-3">
          <span className="text-[15px] font-bold text-fg">Tracker data is invalid</span>
          <span className="text-[13px] leading-[1.5] text-muted-fg">
            This goal has a saved tracker that no longer passes validation (its
            shape predates a change), so it can&apos;t be shown. Re-analyze the
            goal to rebuild it.
          </span>
          <Button variant="tint" tone="lav" size="sm" onClick={onClassify}>
            <Sparkles size={13} />
            Re-analyze this goal
          </Button>
        </Card>
      ) : (
        <Card padding={24} className="flex flex-col items-start gap-3">
          <span className="text-[15px] font-bold text-fg">This goal has no tracker yet</span>
          <span className="text-[13px] leading-[1.5] text-muted-fg">
            Set up a tracker and the analyst picks its type, the cadence and the
            achievement levels it should be graded against.
          </span>
          <Button variant="tint" tone="lav" size="sm" onClick={onClassify}>
            <Sparkles size={13} />
            Set up tracker
          </Button>
        </Card>
      )}
    </div>
  );
}
