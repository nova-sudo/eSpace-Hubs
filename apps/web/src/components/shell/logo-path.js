"use client";

import { useEffect } from "react";
import { setLogoPath } from "@/lib/fly-out";

/** How often a trip is looked at, in ms. */
const EVERY = 40;

/**
 * Where the logo will be, for the parts that fly into and out of it: the
 * stage's own transitions are moved to each moment, the logo is measured, and
 * they are put back, all before anything is painted.
 */
function readPath(stage, logo) {
  const middle = (t) => {
    const r = logo.getBoundingClientRect();
    return { t, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const moving = stage.getAnimations().filter((a) => a.playState === "running" && a.effect);
  if (moving.length === 0) return [middle(0)];
  const was = moving.map((a) => Number(a.currentTime) || 0);
  const left = Math.max(...moving.map((a, i) => a.effect.getComputedTiming().endTime - was[i]));
  const path = [];
  for (let t = 0; t < left; t += EVERY) {
    // Its very end would finish the transition.
    moving.forEach((a, i) => (a.currentTime = Math.min(was[i] + t, a.effect.getComputedTiming().endTime - 1)));
    path.push(middle(t));
  }
  moving.forEach((a, i) => (a.currentTime = was[i]));
  return path;
}

export function useLogoPath(stage, logo) {
  useEffect(() => {
    setLogoPath(() => (stage.current && logo.current ? readPath(stage.current, logo.current) : null));
    return () => setLogoPath(null);
  }, [stage, logo]);
}
