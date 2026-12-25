// Public surface of the integrations feature.
// Dashboard / evidence / snapshots import exclusively from here.
export { PROVIDERS, PROVIDER_IDS, providerDescription } from "./providers";
export { connectionErrorField, describeConnectionError, describeLastError } from "./connection-errors";
export {
  DASHBOARD_PROVIDER_DEPENDENCIES,
  dependencyIsSatisfied,
  getDashboardProviderDependency,
  providerLabel,
  providerListLabel,
} from "./provider-dependencies";
export { ProviderStateCallout } from "./provider-state-callout";
export {
  readIntegrations,
  saveConnection,
  disconnectProvider,
  disconnectAll,
  isConnected,
  getIntegrationsState,
} from "./integrations-store";
export { useIntegrations } from "./use-integrations";
export { refreshIntegrationData } from "./refresh";
export {
  ProviderCacheConfig,
  isLastKnown,
  useProviderFreshness,
  useProviderActivity,
  useLiveStatus,
  deriveLiveStatus,
  providersLabel,
  STALE_AFTER_MS,
} from "./cache";
export * from "./api-clients";
export * from "./hooks";
export * from "./metrics";
