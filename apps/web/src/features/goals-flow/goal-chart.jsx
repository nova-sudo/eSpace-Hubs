"use client";

/**
 * How a measured goal moved: one bar per reading frozen in the snapshots, and
 * a line where the target sits. One series, so the bars are ink and carry
 * their own values; nothing is told by colour alone.
 */

import { goalCompliance } from "@/features/snapshots";
import { Label } from "@/components/ui";
import { chartMax, chartPoints, chartTarget } from "./chart-points";
import { hasOwnNumber, unitOf } from "./goal-copy";

const WORD = { ">=": "at least", ">": "more than", "<=": "at most", "<": "less than", "==": "exactly" };
const fmt = (n) => (Number.isInteger(n) ? n : Math.round(n * 10) / 10);

export function GoalChart({ goalId, spec, snapshots }) {
  if (!hasOwnNumber(spec)) return null;
  const points = chartPoints(goalCompliance(snapshots, goalId).windows, snapshots, goalId);
  if (points.length === 0) return null;
  const target = chartTarget(spec);
  const max = chartMax(points, target);
  const unit = unitOf(spec);
  // A bar has room for its number; past eight only the last one keeps it.
  const direct = points.length <= 8;
  return (
    <figure className="m-0">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <Label>Readings from your snapshots</Label>
        {target ? (
          <Label>
            Target: {WORD[target.op] ? `${WORD[target.op]} ` : ""}
            {fmt(target.value)}
            {unit}
          </Label>
        ) : null}
      </figcaption>
      <div className="relative flex h-[150px] items-end gap-1.5 border-b border-line">
        {target ? (
          <span
            aria-hidden="true"
            className="absolute inset-x-0 z-[1] h-0.5 rounded-full bg-muted-fg opacity-60"
            style={{ bottom: `${(target.value / max) * 100}%` }}
          />
        ) : null}
        {points.map((p, i) => (
          <span
            key={p.key}
            title={`${p.label}: ${fmt(p.value)}${unit}`}
            className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end"
          >
            {direct || i === points.length - 1 ? (
              <span className="mb-1 rounded bg-card-alt px-0.5 text-[11.5px] font-bold tabular-nums leading-none text-fg">
                {fmt(p.value)}
              </span>
            ) : null}
            <span
              className="w-full max-w-[40px] rounded-t-[4px] bg-ink transition-opacity group-hover:opacity-70"
              style={{ height: `${Math.max(1, (Math.max(0, p.value) / max) * 100)}%`, minHeight: 2 }}
            />
          </span>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex gap-1.5">
        {points.map((p, i) => (
          <span key={p.key} className="min-w-0 flex-1 truncate text-center text-[11px] text-muted-fg">
            {direct || i % 2 === (points.length - 1) % 2 ? p.label : ""}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Readings from your snapshots</caption>
        <tbody>
          {points.map((p) => (
            <tr key={p.key}>
              <th scope="row">{p.label}</th>
              <td>
                {fmt(p.value)}
                {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
