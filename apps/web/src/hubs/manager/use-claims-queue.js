"use client";

/** What reports ask me to confirm about goals the app measures by itself: GET /manager/claims. */

import { EMPTY_LIST, useFetchOnce } from "./use-fetch-once";

export function useClaimsQueue() {
  const { loading, data, error, refresh } = useFetchOnce("/manager/claims");
  return { loading, items: Array.isArray(data?.items) ? data.items : EMPTY_LIST, error, refresh };
}
