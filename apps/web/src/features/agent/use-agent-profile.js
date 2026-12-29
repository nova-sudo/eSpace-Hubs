"use client";

/** What the agent keeps for the person between visits: preferences, pinned views, and whether Home opens with news. */

import useSWR from "swr";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api-client";

const KEY = "/agent/profile";
const read = async () => {
  const r = await apiGet(KEY);
  if (!r.ok) throw new Error(r.error?.message || "Couldn't load this.");
  return r.data;
};

export function useAgentProfile() {
  const { data, error, mutate } = useSWR(KEY, read);
  /** Does it, then loads what is there now. Returns why it failed, or null. */
  const then = async (request, fallback) => {
    const r = await request;
    if (!r.ok) return r.error?.message || fallback;
    await mutate();
    return null;
  };
  return {
    profile: data ?? null,
    error: data ? null : error,
    retry: () => void mutate(),
    pin: (hub, place, view) => then(apiPost("/agent/views", { hub, place, view }), "It wasn't pinned. Try again."),
    unpin: (id) => then(apiDelete(`/agent/views/${id}`), "It wasn't unpinned. Try again."),
    remember: (text) => then(apiPost("/agent/memory", { text }), "It wasn't remembered. Try again."),
    forget: (id) => then(apiDelete(`/agent/memory/${id}`), "It wasn't forgotten. Try again."),
    forgetAll: () => then(apiDelete("/agent/memory"), "Nothing was forgotten. Try again."),
    setOpening: (opening) => then(apiPut(KEY, { opening }), "It wasn't saved. Try again."),
  };
}
