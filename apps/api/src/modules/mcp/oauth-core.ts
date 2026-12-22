/**
 * OAuth sign-in for the MCP endpoint — the pure parts: where everything
 * lives, the discovery documents, token minting and scope handling.
 * No IO here, so it is unit-tested directly (mcp-oauth.test.ts).
 *
 * Shape (MCP authorization spec, 2025-11-25):
 *   - the MCP endpoint is the protected resource (RFC 9728 metadata at
 *     /.well-known/oauth-protected-resource/api/v1/mcp);
 *   - the same deployment is the authorization server, its issuer the web
 *     origin (RFC 8414 metadata at /.well-known/oauth-authorization-server);
 *   - clients register dynamically (RFC 7591), use the authorization code
 *     grant with PKCE S256, and get a 1-hour access token plus a rotating
 *     refresh token bound to the MCP resource (RFC 8707).
 *
 * Everything is addressed through the web origin (APP_URL): the API sits
 * behind the web tier's /api/v1 rewrite, and the two /.well-known paths
 * are rewritten to /api/v1/oauth/metadata/* by next.config.mjs.
 */

import { randomBytes } from "node:crypto";
import { ALL_MCP_SCOPES, type McpScope } from "../../db/types.js";
import { OAUTH_ACCESS_PREFIX, hashMcpToken, scopesForAccess } from "./tokens.js";

/** OAuth access tokens: distinct from personal tokens (esh_mcp_) so a lookup goes to the right store. */
export { OAUTH_ACCESS_PREFIX };
export const OAUTH_REFRESH_PREFIX = "esh_mcr_";

export const ACCESS_TTL_SECONDS = 60 * 60;
/** A connection lasts this long after its last refresh. */
export const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** Time the user has to approve on the consent page. */
export const PENDING_TTL_MS = 15 * 60 * 1000;
/** Time the client has to redeem the code. */
export const CODE_TTL_MS = 5 * 60 * 1000;

export const MCP_PATH = "/api/v1/mcp";
export const OAUTH_PATH = "/api/v1/oauth";
export const CONSENT_PATH = "/oauth/mcp";

export interface OAuthUrls {
  issuer: string;
  resource: string;
  resourceMetadata: string;
  authorize: string;
  token: string;
  register: string;
  revoke: string;
  consent: string;
}

/** Every URL the flow uses, from the public web origin (no trailing slash). */
export function oauthUrls(origin: string): OAuthUrls {
  const o = origin.replace(/\/+$/, "");
  return {
    issuer: o,
    resource: `${o}${MCP_PATH}`,
    resourceMetadata: `${o}/.well-known/oauth-protected-resource${MCP_PATH}`,
    authorize: `${o}${OAUTH_PATH}/authorize`,
    token: `${o}${OAUTH_PATH}/token`,
    register: `${o}${OAUTH_PATH}/register`,
    revoke: `${o}${OAUTH_PATH}/revoke`,
    consent: `${o}${CONSENT_PATH}`,
  };
}

/** RFC 8414 authorization server metadata. */
export function authorizationServerMetadata(u: OAuthUrls) {
  return {
    issuer: u.issuer,
    authorization_endpoint: u.authorize,
    token_endpoint: u.token,
    registration_endpoint: u.register,
    revocation_endpoint: u.revoke,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post"],
    scopes_supported: [...ALL_MCP_SCOPES],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${u.issuer}/settings`,
  };
}

/** RFC 9728 protected resource metadata for the MCP endpoint. */
export function protectedResourceMetadata(u: OAuthUrls) {
  return {
    resource: u.resource,
    authorization_servers: [u.issuer],
    scopes_supported: [...ALL_MCP_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "eSpace Hubs",
  };
}

/** The 401 challenge that points a client at the metadata above. */
export function bearerChallenge(u: OAuthUrls, tokenSent: boolean): string {
  const parts = [
    'Bearer realm="eSpace Hubs MCP"',
    `resource_metadata="${u.resourceMetadata}"`,
    `scope="${ALL_MCP_SCOPES.join(" ")}"`,
  ];
  if (tokenSent) parts.push('error="invalid_token"');
  return parts.join(", ");
}

export function newSecret(prefix = ""): { plaintext: string; hash: string } {
  const plaintext = prefix + randomBytes(32).toString("base64url");
  return { plaintext, hash: hashMcpToken(plaintext) };
}

export const hashSecret = hashMcpToken;

/** The known scopes in a space-separated scope string, in canonical order. */
export function parseScopes(raw: string[] | string | undefined | null): McpScope[] {
  const list = Array.isArray(raw) ? raw : (raw ?? "").split(/\s+/);
  const set = new Set(list.map((s) => s.trim()).filter(Boolean));
  return ALL_MCP_SCOPES.filter((s) => set.has(s));
}

/**
 * Scopes the user grants: reading their own goals is always included; the
 * rest only if asked for and allowed. Changing team data needs both
 * switches, team access and changes.
 */
export function grantedScopes(requested: McpScope[], allowWrite: boolean, allowTeam = false): McpScope[] {
  const allowed = new Set<McpScope>(scopesForAccess(allowWrite, allowTeam));
  return ALL_MCP_SCOPES.filter((s) => s === "goals:read" || (allowed.has(s) && requested.includes(s)));
}

/** A resource indicator names this MCP endpoint (trailing slash tolerated). */
export function resourceMatches(resource: string | URL | null | undefined, u: OAuthUrls): boolean {
  if (!resource) return true;
  const r = String(resource).replace(/\/+$/, "");
  return r === u.resource || r === u.issuer;
}

/** The redirect back to the client, success or error, with RFC 9207 `iss`. */
export function clientRedirect(
  redirectUri: string,
  params: Record<string, string | null | undefined>,
  issuer: string,
): string {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  url.searchParams.set("iss", issuer);
  return url.href;
}

/** What the consent page shows about who is asking. */
export function redirectHost(redirectUri: string): string {
  try {
    const u = new URL(redirectUri);
    return u.protocol === "http:" || u.protocol === "https:" ? u.host : `${u.protocol}//`;
  } catch {
    return redirectUri.slice(0, 60);
  }
}
