"use client";

/**
 * Keeps goals' readings and achievement levels current while no page shows
 * their trackers. A tracker's live number (CI/CD, code host, scorecard) and its
 * grade are worked out by the mounted tracker, and Home, Overview, Evidence and
 * the weekly snapshot only read what it left behind. So the trackers are
 * mounted here, out of sight and for a moment: every goal once a day, and a
 * goal again after something was logged for it (tracker-refresh-plan.js).
 */

import { useEffect, useRef, useState } from "react";
import { useSession } from "@/features/auth";
import { getInputsState, readGoalEntries, useAllGoalInputs } from "@/features/goal-inputs";
import { SPEC_KIND_META, SPEC_VARIANTS } from "@/features/goal-specs";
import { useGoalTier } from "@/features/goal-tiers";
import { GoalWidget, WidgetErrorBoundary, useGoalWidgetItems } from "@/features/goal-widgets";
import { goalSignature, goalsToRefresh, markRefreshed } from "./tracker-refresh-plan";

const KEY = "espace-devhub:tracker-refresh";
/** The page comes first. */
const WAIT_MS = 4000;
/** Long enough for the providers to answer; one that doesn't keeps its last reading. */
const STAY_MS = 15000;

function read(userId) {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return kept?.userId === userId ? kept : null;
  } catch {
    return null;
  }
}
function write(value) {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* it runs again on the next page */
  }
}

/** The grade needs no tracker on the page, only this hook. */
function Grade({ spec }) {
  useGoalTier(spec.goalId, spec);
  return null;
}

export function TrackerRefresh() {
  const userId = useSession().user?.id ?? null;
  const { items, ready } = useGoalWidgetItems();
  useAllGoalInputs();
  const [due, setDue] = useState([]);

  const signed =
    ready && getInputsState().fetched
      ? items.map((it) => ({ ...it, signature: goalSignature(it.spec, readGoalEntries(it.goal.id)) }))
      : null;
  // The stores hand out new objects on every render; this says when a goal really changed.
  const key = signed?.map((it) => `${it.goal.id}:${it.signature}`).join(" ") ?? null;
  const now = useRef(signed);
  now.current = signed;

  useEffect(() => {
    if (key === null || !userId) return undefined;
    const day = new Date().toDateString();
    const batch = goalsToRefresh({ items: now.current, day, seen: read(userId) });
    if (batch.length === 0) return undefined;
    let done;
    const begin = setTimeout(() => {
      setDue(batch);
      done = setTimeout(() => {
        write({ userId, ...markRefreshed({ items: batch, day, seen: read(userId) }) });
        setDue([]);
      }, STAY_MS);
    }, WAIT_MS);
    return () => {
      clearTimeout(begin);
      clearTimeout(done);
      setDue([]);
    };
  }, [key, userId]);

  if (due.length === 0) return null;
  return (
    <div hidden aria-hidden="true" inert>
      {due.map(({ goal, spec }) => (
        <WidgetErrorBoundary key={goal.id}>
          <Grade spec={spec} />
          {SPEC_KIND_META[spec.widget]?.variant === SPEC_VARIANTS.AUTO ? <GoalWidget goal={goal} spec={spec} bare /> : null}
        </WidgetErrorBoundary>
      ))}
    </div>
  );
}
