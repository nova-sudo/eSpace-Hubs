"use client";

/**
 * What Home asks of the person: this week's things to do, a new user's first
 * steps, and tools that aren't connected. It gathers what the page and the
 * Plan page already hold; `this-week.js` and `first-steps.js` decide.
 */

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { ANALYST_MODES, useAnalystOptional, useWaitingProposals } from "@/features/analyst";
import { useSession } from "@/features/auth";
import { usePlanDue } from "@/features/completion-plan";
import { isContextComplete } from "@/features/goal-context";
import { CONNECT_PATH, goalPath, isNotConnected, readInputs, useConnectedProviders } from "@/features/goal-inputs";
import { GOAL_READINESS, goalReadiness } from "@/features/goal-widgets";
import { useHubLink } from "@/features/hubs";
import { firstSteps } from "./first-steps";
import { getHiddenFor, hideFirstSteps, subscribeHiddenFor } from "./first-steps-store";
import { SETUP, thisWeek } from "./this-week";

export const ADD_GOALS = "/settings?tab=goals";

const SETUP_OF = { [GOAL_READINESS.NEEDS_CONTEXT]: SETUP.ANSWERS, [GOAL_READINESS.REJECTED]: SETUP.REJECTED };

export function useHomeTodo(treeRows) {
  const { user } = useSession();
  const plan = usePlanDue();
  const { count: proposals } = useWaitingProposals();
  const connected = useConnectedProviders();
  const hiddenFor = useSyncExternalStore(subscribeHiddenFor, getHiddenFor, () => null);

  const goals = useMemo(
    () =>
      treeRows.flatMap((r) => r.l2s).map((item) => {
        const readiness = goalReadiness(item.spec, isContextComplete(item.spec));
        return { ...item, readiness, setup: item.spec ? SETUP_OF[readiness] : undefined };
      }),
    [treeRows],
  );
  const manual = goals.filter((x) => x.readiness === GOAL_READINESS.READY && !x.status.auto);
  const steps =
    hiddenFor && hiddenFor === user?.id
      ? null
      : firstSteps({
          goals: goals.length,
          trackers: goals.filter((x) => x.spec).length,
          manual: manual.length,
          logged: Object.values(readInputs()).some((entries) => entries.length > 0),
          connected: Boolean(connected?.size),
          proposals,
          firstGoalId: manual[0]?.goal.id ?? null,
        });

  const { actions, today, ready, failed } = plan;
  const items = useMemo(() => thisWeek({ items: goals, plan: actions, proposals, today, now: Date.now() }), [goals, actions, proposals, today]);

  return {
    items,
    ready,
    planFailed: failed,
    steps,
    hideSteps: user ? () => hideFirstSteps(user.id) : null,
    /** Goals nothing reads because their tool isn't connected. */
    unread: goals.filter((x) => isNotConnected(x.status)).length,
  };
}

/** Turns a thing to do's `to` into the props of a link or a button. */
export function useTodoTarget() {
  const link = useHubLink();
  const requestOpen = useAnalystOptional()?.requestOpen;
  const { open } = useWaitingProposals();
  return useCallback(
    (to) => {
      if (to.goalId) return { href: link(goalPath(to.goalId)) };
      if (to.plan) return { href: link("/plan") };
      if (to.goals) return { href: link(ADD_GOALS) };
      if (to.tools) return { href: link(CONNECT_PATH) };
      return { onClick: to.proposals ? open : () => requestOpen?.(ANALYST_MODES.ANALYSIS) };
    },
    [link, open, requestOpen],
  );
}
