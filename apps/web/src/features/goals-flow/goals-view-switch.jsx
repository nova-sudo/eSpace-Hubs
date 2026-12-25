"use client";

/**
 * Map, Board, Timeline: the three ways to see every goal on a hub whose home
 * is the goals map. The map is the home itself, the other two are views of
 * `/goals`, so picking one goes to its address.
 */

import { useRouter } from "next/navigation";
import { SegmentedControl } from "@/components/ui";
import { useHubLink } from "@/features/hubs";

const OPTIONS = [
  { value: "map", label: "Map" },
  { value: "board", label: "Board" },
  { value: "timeline", label: "Timeline" },
];

/** @param {{ view: "map"|"timeline"|"board", className?: string }} props */
export function GoalsViewSwitch({ view, className }) {
  const router = useRouter();
  const link = useHubLink();
  return (
    <SegmentedControl
      as="radiogroup"
      ariaLabel="Goals view"
      options={OPTIONS}
      value={view}
      onChange={(next) => router.push(link(next === "map" ? "" : `/goals?view=${next}`))}
      size="sm"
      className={className}
    />
  );
}
