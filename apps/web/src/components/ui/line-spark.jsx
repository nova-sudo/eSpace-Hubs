"use client";

import dynamic from "next/dynamic";

/** Recharts is large, and this barrel is on every page: it loads with the first chart that is drawn. */
const LineSparkChart = dynamic(() => import("./line-spark-chart"), { ssr: false });

/**
 * Recharts-backed line chart for small inline tile usage.
 *
 * One primitive for every sparkline-scale chart in the app so the rendering
 * stays consistent across tiles. If you need tooltips or axis labels, reach
 * for recharts directly inside the tile — this stays opinionated and small.
 * The box has its height from the start, so nothing moves when the chart arrives.
 */
export function LineSpark({
  data = [],
  color = "var(--ink)",
  height = 36,
  strokeWidth = 1.5,
  fillOpacity = 0.12,
  showDots = false,
  className,
}) {
  const rows = data.map((v, i) => ({ i, n: typeof v === "number" ? v : (v.n ?? 0) }));
  if (rows.length < 2) return null;

  return (
    <div className={className} style={{ width: "100%", height }}>
      <LineSparkChart rows={rows} color={color} strokeWidth={strokeWidth} fillOpacity={fillOpacity} showDots={showDots} />
    </div>
  );
}
