"use client";

import { useId } from "react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";

/** The drawing inside `<LineSpark>`; it fills the box that gives it. */
export default function LineSparkChart({ rows, color, strokeWidth, fillOpacity, showDots }) {
  const id = useId().replace(/:/g, "_");
  const gradId = `line-spark-${id}`;

  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={rows} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={fillOpacity} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area
          type="monotone"
          dataKey="n"
          stroke={color}
          strokeWidth={strokeWidth}
          fill={`url(#${gradId})`}
          dot={showDots ? { r: 2, fill: color, strokeWidth: 0 } : false}
          activeDot={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
