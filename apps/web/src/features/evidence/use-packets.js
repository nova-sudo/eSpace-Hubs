"use client";

/** The person's submitted packets, and who reads them. */

import useSWR from "swr";
import { apiGet } from "@/lib/api-client";

async function get(path) {
  const r = await apiGet(path);
  if (!r.ok) throw new Error(r.error?.message || "Couldn't load your packets.");
  return r.data;
}

/** Newest first: `{ id, submittedAt, hasManager, … }`. `add` shows a new one at once, then re-reads the list. */
export function useMyPackets() {
  const { data, mutate } = useSWR("/review-packets/mine", get, { revalidateOnFocus: false });
  const add = (packet) =>
    mutate((now) => ({ ...now, packets: [packet, ...(now?.packets ?? []).filter((p) => p.id !== packet.id)] }), {
      revalidate: true,
    });
  return { packets: data?.packets ?? [], add };
}

/** undefined while it loads or when it can't be read, null when there is none. */
export function useMyManager() {
  const { data } = useSWR("/my-reports/manager", get, { revalidateOnFocus: false });
  return data ? (data.manager ?? null) : undefined;
}
