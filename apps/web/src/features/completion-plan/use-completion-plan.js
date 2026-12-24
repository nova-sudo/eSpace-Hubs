"use client";

/**
 * The signed-in user's plan, from GET /completion-plan. The chat can change
 * the same plan, so it is read again whenever the tab gets focus.
 */

import useSWR, { mutate as mutateAnywhere } from "swr";
import { apiGet, apiPatch, apiPost, apiPut } from "@/lib/api-client";
import { keepMove } from "./move-action";
import { withTicks } from "./plan-checklist";

export const PLAN_KEY = "/completion-plan";

async function fetchPlan(path) {
  const r = await apiGet(path);
  if (!r.ok) throw r.error ?? { code: "error", message: "Request failed." };
  return r.data;
}

export function useCompletionPlan() {
  const { data, error, isValidating, mutate } = useSWR(PLAN_KEY, fetchPlan, {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  });
  return {
    data,
    error,
    refreshing: isValidating,
    reload: () => mutate(),
    /** Show a plan that was just saved, then read it again. */
    show: (saved) => void mutate((page) => ({ ...page, ...saved })),
    /** Keep a tick that was just saved. */
    ticked: ({ actionId, done, version }) =>
      void mutate((page) => page && { ...page, version, goals: withTicks(page.goals, { [actionId]: done }) }, { revalidate: false }),
  };
}

/** First actions for the chosen tiers. Stores nothing. */
export const draftPlan = (targets) => apiPost(`${PLAN_KEY}/draft`, { targets });

export const savePlan = (goals, baseVersion) => apiPut(PLAN_KEY, { goals, baseVersion });

/** Keep a suggested move, then show the plan as it now is wherever it is on screen. */
export async function keepPlanMove(move) {
  const r = await keepMove(move, { load: () => apiGet(PLAN_KEY), save: savePlan });
  if (r.status === "kept") await mutateAnywhere(PLAN_KEY, (page) => page && { ...page, ...r.saved });
  if (r.status === "changed") await mutateAnywhere(PLAN_KEY);
  return r;
}

export const tickAction = (id, done) => apiPatch(`${PLAN_KEY}/actions/${encodeURIComponent(id)}`, { done });

export async function latestVersion() {
  const r = await apiGet(PLAN_KEY);
  return r.ok ? { ok: true, data: r.data.version } : r;
}
