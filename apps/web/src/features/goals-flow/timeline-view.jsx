"use client";

/**
 * Timeline — one row per goal across a 12-month axis.
 *
 * The axis is the CYCLE (the calendar year this product grades on), and each
 * cell is the state of whatever cadence windows fall inside that month, taken
 * straight from `cadenceWindowsFor` — a weekly goal packs four or five
 * windows into a cell, a quarterly one spans three. The cell reports the
 * worst of them, because that is the one that needs you: owed beats current
 * beats partly filled beats filled. The same grey pacing tick the summary row draws is laid over
 * every axis, so "behind" is something you see rather than read.
 */

import { ChevronDown } from "lucide-react";
import { Badge, Card, Label, yearElapsedPercent } from "@/components/ui";
import { GoalTierBadge } from "@/features/goal-tiers";
import { cn } from "@/lib/cn";
import { humanizeKind } from "./flow-row-meta";
import { ASSIGNED_ROOT_ID } from "@espace-devhub/shared/goal-specs";
import { AssignedBadge } from "@/features/assigned-goals";

const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

const CELL_STYLE = {
  filled: { background: "var(--ink)" },
  // Has an entry, but not everything the period asks for (as on the goal page).
  partly: { background: "var(--lemon)" },
  owed: { background: "transparent", border: "1.5px solid var(--peach-text)" },
  current: { background: "var(--card-alt)", border: "1.5px dashed var(--dim-fg)" },
  settled: { background: "var(--card-alt)", opacity: 0.6 },
  future: { background: "var(--card-alt)" },
  // Ended before the tracker was created — neutral, never peach.
  before: { background: "var(--card-alt)", opacity: 0.35 },
  none: { background: "var(--card-alt)", opacity: 0.45 },
};

const CELL_TITLE = {
  partly: "Partly filled",
  before: "Before this tracker existed — you can still backfill it.",
};

/** Worst-first, so a month holding one owed window reads as owed. A month
 *  that is only pre-tracker windows reads "before", not "upcoming". */
const CELL_PRIORITY = ["owed", "current", "partly", "filled", "settled", "before"];

/** The 12 month cells for one goal, or null when it has no cadence at all. */
function monthCells({ cyc, partly }, year) {
  if (!cyc) return null;
  const windows = (cyc.windows || []).map((w) => (partly?.has(w.key) ? { ...w, state: "partly" } : w));
  if (windows.length === 0) return null;
  return Array.from({ length: 12 }, (_, m) => {
    const start = Date.UTC(year, m, 1);
    const end = Date.UTC(year, m + 1, 1);
    const hits = windows.filter((w) => w.start < end && w.end > start);
    if (hits.length === 0) return "none";
    for (const state of CELL_PRIORITY) {
      if (hits.some((w) => w.state === state)) return state;
    }
    return "future";
  });
}

export function TimelineView({
  rows,
  selectedId,
  onSelect,
  collapsedIds,
  onToggleGroup,
  focusedId,
  registerRow,
  density = "comfortable",
}) {
  const compact = density === "dense";
  const now = new Date();
  const year = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();
  const expected = yearElapsedPercent();

  return (
    <Card padding={20} className="flex flex-col">
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-3 border-b border-line pb-2.5 sm:grid-cols-[minmax(130px,230px)_minmax(0,1fr)_96px]">
        <Label>Goal · {year}</Label>
        <div className="hidden grid-cols-12 gap-[3px] sm:grid">
          {MONTH_INITIALS.map((m, i) => (
            <span
              key={`${m}-${i}`}
              className={cn(
                "text-center text-[11px]",
                i === currentMonth ? "font-extrabold text-fg" : "font-medium text-muted-fg",
              )}
            >
              {m}
            </span>
          ))}
        </div>
        <Label className="hidden text-right sm:block">Tier</Label>
      </div>

      {rows.map((row) => {
        const collapsed = collapsedIds.has(row.l1.id);
        return (
          <div key={row.l1.id} className="flex flex-col">
            <h2 className="m-0">
            <button
              type="button"
              onClick={() => onToggleGroup(row.l1.id)}
              aria-expanded={!collapsed}
              className="flex w-full items-center gap-2 border-t border-line pb-1.5 pt-3 text-left"
            >
              <Label className="min-w-0 truncate" title={row.l1.title || "Untitled objective"}>
                {row.l1.title || "Untitled objective"}
              </Label>
              {row.l1.id === ASSIGNED_ROOT_ID ? (
                <AssignedBadge names={row.l2s.map((x) => x.goal?.assigned?.byName)} />
              ) : null}
              <Badge tone="neutral">{row.l2s.length}</Badge>
              <ChevronDown
                size={13}
                className={cn(
                  "shrink-0 text-muted-fg transition-transform",
                  collapsed ? "-rotate-90" : "",
                )}
              />
            </button>
            </h2>

            {collapsed
              ? null
              : row.l2s.map((it) => {
                  const cells = monthCells(it.status, year);
                  const title = it.goal.title || it.spec?.title || "(untitled)";
                  return (
                    <button
                      key={it.goal.id}
                      type="button"
                      data-goal-row={it.goal.id}
                      ref={(el) => registerRow(it.goal.id, el)}
                      tabIndex={focusedId === it.goal.id ? 0 : -1}
                      aria-current={it.goal.id === selectedId ? "true" : undefined}
                      onClick={() => onSelect(it.goal.id)}
                      className={cn(
                        "grid grid-cols-[minmax(0,1fr)] items-center gap-3 border-t border-line text-left sm:grid-cols-[minmax(130px,230px)_minmax(0,1fr)_96px]",
                        compact ? "py-2" : "py-3",
                      )}
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[13px] font-bold text-fg" title={title}>
                          {title}
                        </span>
                        <span className="truncate text-[11px] text-muted-fg">
                          {it.spec ? humanizeKind(it.spec.widget) : "No tracker"}
                          {it.status.logged?.due > 0 ? ` · ${it.status.logged.done} of ${it.status.logged.due} logged` : ""}
                        </span>
                      </span>

                      <span className="relative grid grid-cols-12 gap-[3px]">
                        {Array.from({ length: 12 }, (_, i) => {
                          const state = cells ? cells[i] : "none";
                          return (
                            <span
                              key={i}
                              title={CELL_TITLE[state]}
                              className="rounded-[var(--radius-md)]"
                              style={{
                                height: compact ? 12 : 15,
                                boxSizing: "border-box",
                                ...(CELL_STYLE[state] || CELL_STYLE.none),
                              }}
                            />
                          );
                        })}
                        <span
                          aria-hidden="true"
                          title={`Expected by now: ${Math.round(expected)}%`}
                          style={{
                            position: "absolute",
                            top: -3,
                            bottom: -3,
                            left: `${expected}%`,
                            width: 2,
                            borderRadius: 2,
                            background: "var(--dim-fg)",
                          }}
                        />
                      </span>

                      <span className="flex justify-start sm:justify-end">
                        {it.spec ? (
                          <GoalTierBadge goalId={it.goal.id} spec={it.spec} />
                        ) : (
                          <Badge tone="neutral">No tracker</Badge>
                        )}
                      </span>
                    </button>
                  );
                })}
          </div>
        );
      })}
    </Card>
  );
}
