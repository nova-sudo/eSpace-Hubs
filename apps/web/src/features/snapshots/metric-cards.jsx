"use client";

import { Card, Delta, Label } from "@/components/ui";
import { cn } from "@/lib/cn";

const show = (value, unit) => (value == null ? "—" : `${value}${unit}`);

/**
 * The five headline numbers of the later week, each with its change since the
 * earlier one. With `onSelect` a card also picks what the trend chart draws.
 */
export function MetricCards({ metrics, olderName, selected, onSelect }) {
  return (
    <div role="group" aria-label="Headline metrics" className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
      {metrics.map((m) => {
        const active = m.id === selected;
        const body = (
          <>
            <Label>{m.label}</Label>
            <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[34px] font-extrabold leading-none tracking-[-0.04em] tabular-nums text-fg">
                {show(m.newer, m.unit)}
              </span>
              {olderName && m.delta != null ? (
                m.delta === 0 ? (
                  <span className="text-[12px] font-semibold text-muted-fg">no change</span>
                ) : (
                  <Delta value={m.delta} invert={m.better === "lower"} />
                )
              ) : null}
            </span>
            <span className="mt-2 block text-[12px] leading-[1.4] text-muted-fg">
              {m.newer == null ? "provider data unavailable" : m.sub}
              {olderName ? (
                <span className="block">
                  {olderName}: {show(m.older, m.unit)}
                </span>
              ) : null}
            </span>
          </>
        );
        return (
          <Card key={m.id} data-fly padding={0} className="overflow-visible last:col-span-2 sm:last:col-span-1">
            {onSelect ? (
              <button
                type="button"
                aria-pressed={active}
                title={`Show ${m.label.toLowerCase()} in the trend`}
                onClick={() => onSelect(m.id)}
                className={cn(
                  "h-full w-full rounded-[var(--radius-xl)] px-4 py-4 text-left transition-shadow",
                  active ? "ring-2 ring-ink" : "hover:ring-2 hover:ring-track",
                )}
              >
                {body}
              </button>
            ) : (
              <div className="px-4 py-4">{body}</div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
