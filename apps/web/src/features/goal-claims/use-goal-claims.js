"use client";

/** Data layer for claims: one SWR read of everything I claimed, and the two writes. */

import { useMemo } from "react";
import useSWR, { mutate } from "swr";
import { clearedDefects } from "@espace-devhub/shared/goal-specs";
import { apiDelete, apiGet, apiPost } from "@/lib/api-client";
import { currentClaims, goalOf } from "./claim-model";

const KEY = "/goal-claims";
const OPTS = { revalidateOnFocus: true, shouldRetryOnError: false, dedupingInterval: 30_000 };
const NONE = Object.freeze([]);

async function fetcher(path) {
  const r = await apiGet(path);
  if (!r.ok) throw r.error ?? { code: "error", message: "Couldn't load what you told your manager." };
  return Array.isArray(r.data?.claims) ? r.data.claims : [];
}

/** The claims that still speak for one goal. `isLoading` until the first answer. */
export function useGoalClaims(goalId) {
  const { data, isLoading } = useSWR(goalId ? KEY : null, fetcher, OPTS);
  const claims = useMemo(() => (data ? currentClaims(data, goalId) : NONE), [data, goalId]);
  return { claims, isLoading };
}

/** Keys of the fixes a manager agreed weren't for this person's defects. Asks only when `active`. */
export function useClearedDefects(active) {
  const { data, isLoading } = useSWR(active ? KEY : null, fetcher, OPTS);
  const cleared = useMemo(() => clearedDefects(data), [data]);
  return { cleared, isLoading };
}

/** Send one to my manager. Resolves to `{ claim, sentTo }`; throws the API's `{ code, message }`. */
export async function addClaim({ goalId, ...input }) {
  const r = await apiPost(KEY, { goalId: goalOf(goalId), ...input });
  if (!r.ok) throw r.error ?? { message: "Couldn't send it." };
  void mutate(KEY);
  return r.data;
}

export async function withdrawClaim(id) {
  const r = await apiDelete(`${KEY}/${encodeURIComponent(id)}`);
  if (!r.ok) throw r.error ?? { message: "Couldn't take it back." };
  void mutate(KEY);
}
