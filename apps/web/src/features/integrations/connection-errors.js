/**
 * Turn a failed provider call into guidance a person can act on.
 *
 * Inputs are either the Error thrown by `proxyFetch` (carries
 * `status`, `code`, `provider`, `detail`) or the `{code, message}`
 * envelope the API client returns from `saveConnection`. Output is a
 * short sentence — no status-line prefixes, no HTML, no "fetch failed".
 *
 * Codes come from apps/api/src/modules/integrations/proxy.ts:
 *   integration_not_connected   401  no token on file
 *   integration_misconfigured   401/400  token/URL fails validation
 *   integration_timeout         504
 *   integration_unreachable     502  network-layer failure upstream
 *   integration_upstream_blocked 400  endpoint resolves to a private IP
 *   companion_unreachable       502  paired companion is offline
 * Anything else with a status is an upstream (GitHub/GitLab/Jira/
 * Jenkins) HTTP status passed straight through.
 */

const SCOPE_HINTS = {
  gitlab: "read_api, read_user and read_repository",
  github: "repo and read:user",
  jenkins: "Overall/Read and Job/Read",
};

/** What is wrong with a refused credential, in the provider's own terms. */
function refused(provider, label) {
  if (provider === "jira") return "Jira didn't accept these sign-in details. Check them and try again.";
  const scopes = SCOPE_HINTS[provider];
  return `${label} didn't accept this ${provider === "github" ? "sign-in" : "token"}. It may be wrong, expired or missing a permission${scopes ? ` (it needs ${scopes})` : ""}.`;
}

function hostOf(url) {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return String(url).replace(/^https?:\/\//, "");
  }
}

/**
 * @param {unknown} err
 * @param {{ provider?: string, label?: string, url?: string }} [ctx]
 * @returns {string}
 */
export function describeConnectionError(err, ctx = {}) {
  const provider = ctx.provider || err?.provider || "";
  const label = ctx.label || provider || "the provider";
  const host = hostOf(ctx.url);
  const where = host ? `${label} at ${host}` : label;

  const code = err?.code || err?.error?.code || null;
  const status = typeof err?.status === "number" ? err.status : null;
  const rawMessage = err?.message || err?.error?.message || "";

  switch (code) {
    case "integration_not_connected":
      return `${label} isn't connected yet: what you entered didn't reach the server. Try again.`;
    case "integration_misconfigured":
      return stripPrefix(rawMessage, provider) || `${label} is missing an address or sign-in details. Check the form and try again.`;
    case "integration_timeout":
      return `${where} took too long to answer. Try again in a moment. If it's on your company network, check the VPN.`;
    case "integration_unreachable":
      return `Couldn't reach ${where}. Check the address. If it's on your company network, check the VPN.`;
    case "integration_upstream_blocked":
      // The server's message is the accurate one here (private-network
      // policy + the companion alternative). Keep it.
      return stripPrefix(rawMessage, provider);
    case "companion_unreachable":
      return "Your companion app is offline. Open it on your laptop and try again.";
    case "network_error":
      return "Couldn't reach the server. Check your connection and try again.";
    case "unauthenticated":
    case "totp_required":
      return "Your session expired. Sign in again, then try again.";
    case "rate_limited":
      return `${label} is getting too many requests. Wait a minute and try again.`;
    default:
      break;
  }

  switch (status) {
    case 401:
      return refused(provider, label);
    case 403:
      return `${label} knows this account but refused the request. ${SCOPE_HINTS[provider] ? `The token is probably missing a permission (it needs ${SCOPE_HINTS[provider]})` : "It may not have access"}, or the account is blocked.`;
    case 404:
      return `${where} answered "not found". The address is probably wrong.`;
    case 429:
      return `${label} is getting too many requests. Wait a minute and try again.`;
    case 502:
    case 503:
      return `${where} is unavailable right now. Try again shortly.`;
    case 504:
      return `${where} took too long to answer. Try again in a moment.`;
    default:
      break;
  }

  if (/not configured/i.test(rawMessage)) {
    return `${label} sign-in isn't set up for your organisation yet. Ask your admin to set it up.`;
  }

  const detail = stripPrefix(err?.detail || rawMessage, provider);
  if (!detail || /fetch failed|failed to fetch/i.test(detail)) {
    return `Couldn't reach ${where}. Check the address and your connection, then try again.`;
  }
  return detail;
}

/**
 * The same sentence for the error the server keeps on a connection
 * (`lastError`): "gitlab 401", "Timeout after 30s" or "Network: ECONN…".
 */
export function describeLastError(lastError, ctx = {}) {
  const raw = String(lastError || "");
  const status = raw.match(/^\w+\s+(\d{3})\b/);
  if (status) return describeConnectionError({ status: Number(status[1]) }, ctx);
  if (/^timeout/i.test(raw)) return describeConnectionError({ code: "integration_timeout" }, ctx);
  if (/^network/i.test(raw)) return describeConnectionError({ code: "integration_unreachable" }, ctx);
  return describeConnectionError({ message: raw }, ctx);
}

/** Which field of a connect form an error belongs beside: "url" or "secret". */
export function connectionErrorField(err) {
  const code = err?.code || err?.error?.code;
  if (["integration_unreachable", "integration_timeout", "integration_upstream_blocked", "integration_misconfigured"].includes(code)) {
    return "url";
  }
  return err?.status === 404 ? "url" : "secret";
}

/** Drop the "<provider> <status>: " prefix proxyFetch prepends. */
function stripPrefix(message, provider) {
  if (!message) return "";
  let out = String(message);
  if (provider) {
    out = out.replace(new RegExp(`^${provider}\\s+\\d{3}:?\\s*`, "i"), "");
  }
  return out.trim();
}
