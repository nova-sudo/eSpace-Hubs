"use client";

/**
 * The signed-in user's plan, from GET /completion-plan. The chat can change
 * the same plan, so it is read again whenever the tab gets focus.
 */

import useSWR from "swr";
import { apiGet } from "@/lib/api-client";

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
  return { data, error, refreshing: isValidating, reload: () => void mutate() };
}
