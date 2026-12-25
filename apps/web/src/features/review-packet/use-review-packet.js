"use client";

import useSWR from "swr";

import { apiGet } from "@/lib/api-client";

async function fetchPacket(path) {
  const res = await apiGet(path);
  if (!res.ok) {
    const err = new Error(res.error?.message || "Couldn't load the review packet.");
    err.code = res.error?.code;
    throw err;
  }
  return res.data;
}

/** One stored review packet — owner, their manager or an admin may read it. */
export function useReviewPacket(id) {
  const { data, error, isLoading, mutate } = useSWR(id ? `/review-packets/${encodeURIComponent(id)}` : null, fetchPacket);
  return {
    loading: Boolean(id) && isLoading,
    packet: data?.packet ?? null,
    /** "owner" | "manager" | "admin" */
    access: data?.access ?? null,
    /** The person's packets, newest first: `{ id, submittedAt, goalCount }`. */
    versions: data?.versions ?? [],
    /** The packet before this one, with its goal rows. */
    previous: data?.previous ?? null,
    error: error ?? null,
    refresh: () => mutate(),
  };
}
