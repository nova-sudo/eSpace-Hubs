"use client";

import { useMemo } from "react";
import { getIntegrationsState, useIntegrations } from "@/features/integrations";

/**
 * The tools this person has connected, as a Set of provider ids, or null until
 * the list has loaded: "not connected" is a claim, so it waits for the answer.
 */
export function useConnectedProviders() {
  const { connectedProviders } = useIntegrations();
  const known = getIntegrationsState().fetched;
  return useMemo(() => (known ? new Set(connectedProviders) : null), [known, connectedProviders]);
}
