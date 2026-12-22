/**
 * The OAuth authorization server behind MCP sign-in, as the MCP SDK's
 * `OAuthServerProvider`. The SDK's handlers do the protocol (request
 * parsing, client authentication, PKCE verification, rate limits); this
 * class decides what to store and issue. Storage is the `GrantStore`
 * interface: Mongo in production (oauth-store.ts), in memory in tests.
 *
 * Flow:
 *   1. /authorize → `authorize()` stores a pending grant and sends the
 *      browser to the website's consent page with a one-time request id.
 *   2. The signed-in user approves there (`decideRequest`); the grant
 *      becomes a code bound to that user and the browser goes back to the
 *      client's redirect URI.
 *   3. /token redeems the code (PKCE checked by the SDK) for a 1-hour
 *      access token and a refresh token; refreshing rotates both.
 */

import type { Response } from "express";
import type { ObjectId } from "mongodb";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import {
  InvalidGrantError,
  InvalidScopeError,
  InvalidTargetError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { AuthorizationParams, OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type {
  OAuthClientInformationFull,
  OAuthTokenRevocationRequest,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { ALL_MCP_SCOPES, type McpOAuthGrant, type McpScope, type User } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import { managesTeam } from "./team-access.js";
import {
  ACCESS_TTL_SECONDS,
  CODE_TTL_MS,
  OAUTH_ACCESS_PREFIX,
  OAUTH_REFRESH_PREFIX,
  PENDING_TTL_MS,
  REFRESH_TTL_MS,
  clientRedirect,
  grantedScopes,
  hashSecret,
  newSecret,
  parseScopes,
  redirectHost,
  resourceMatches,
  type OAuthUrls,
} from "./oauth-core.js";

export type NewGrant = Omit<McpOAuthGrant, "_id">;

export interface IssuedTokens {
  accessHash: string;
  refreshHash: string;
  accessExpiresAt: Date;
  expiresAt: Date;
}

/** Persistence for clients and grants. Every lookup is by a secret's hash. */
export interface GrantStore {
  getClient(clientId: string): Promise<OAuthClientInformationFull | undefined>;
  saveClient(info: OAuthClientInformationFull): Promise<void>;
  insertGrant(grant: NewGrant): Promise<void>;
  /** A pending grant by its request id hash, if not expired. */
  findPending(requestHash: string, now: Date): Promise<McpOAuthGrant | null>;
  /** pending → code, atomically. */
  approve(
    requestHash: string,
    now: Date,
    set: { userId: ObjectId; orgId: ObjectId; scopes: McpScope[]; codeHash: string; expiresAt: Date },
  ): Promise<McpOAuthGrant | null>;
  /** Drop a pending grant (the user said no). */
  deny(requestHash: string, now: Date): Promise<McpOAuthGrant | null>;
  findCode(codeHash: string, clientId: string, now: Date): Promise<McpOAuthGrant | null>;
  /** code → active, atomically: a code is redeemed once. */
  redeemCode(codeHash: string, clientId: string, now: Date, tokens: IssuedTokens): Promise<McpOAuthGrant | null>;
  /** Swap a live refresh token for new tokens, atomically — only if the grant holds every `requiredScopes`. */
  rotateRefresh(
    refreshHash: string,
    clientId: string,
    now: Date,
    tokens: IssuedTokens,
    requiredScopes: McpScope[],
  ): Promise<McpOAuthGrant | null>;
  /** An active grant by access token hash, if the access token is live. */
  findByAccess(accessHash: string, now: Date): Promise<McpOAuthGrant | null>;
  /** Revoke the grant that holds this access or refresh token hash for this client. */
  revokeByToken(hash: string, clientId: string, now: Date): Promise<void>;
}

export interface ConsentUser {
  _id: ObjectId;
  orgId: ObjectId;
  status: string;
  role: User["role"];
  roles?: User["roles"];
}

/** What the consent page shows for a pending request. */
export interface ConsentRequestView {
  clientName: string;
  clientUri: string | null;
  redirectHost: string;
  requestedScopes: McpScope[];
  /** The signed-in user is a manager and the app asked for team access. */
  canShareTeam: boolean;
  expiresAt: string;
}

const requestNotFound = () =>
  new HttpError(
    404,
    "oauth_request_not_found",
    "This sign-in request has expired or was already used. Start again from your AI assistant.",
  );

export class McpOAuthProvider implements OAuthServerProvider {
  constructor(
    private readonly store: GrantStore,
    private readonly urls: () => OAuthUrls,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get clientsStore(): OAuthRegisteredClientsStore {
    return {
      getClient: (id) => this.store.getClient(id),
      registerClient: async (client) => {
        const full = client as OAuthClientInformationFull;
        await this.store.saveClient(full);
        return full;
      },
    };
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const u = this.urls();
    if (!resourceMatches(params.resource, u)) {
      throw new InvalidTargetError("This authorization server only issues tokens for the eSpace Hubs MCP endpoint.");
    }
    const now = this.now();
    const request = newSecret();
    const asked = parseScopes(params.scopes ?? []);
    await this.store.insertGrant({
      stage: "pending",
      clientId: client.client_id,
      clientName: (client.client_name || "An AI assistant").slice(0, 200),
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      state: params.state ?? null,
      // No (known) scope asked for: offer everything and let the user choose.
      requestedScopes: asked.length > 0 ? asked : [...ALL_MCP_SCOPES],
      resource: params.resource ? params.resource.href : null,
      requestHash: request.hash,
      codeHash: null,
      accessHash: null,
      refreshHash: null,
      accessExpiresAt: null,
      userId: null,
      orgId: null,
      scopes: [],
      createdAt: now,
      approvedAt: null,
      lastUsedAt: null,
      lastClient: null,
      expiresAt: new Date(now.getTime() + PENDING_TTL_MS),
      revokedAt: null,
    });
    res.redirect(302, `${u.consent}?request=${encodeURIComponent(request.plaintext)}`);
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string): Promise<string> {
    const grant = await this.store.findCode(hashSecret(code), client.client_id, this.now());
    if (!grant) throw new InvalidGrantError("Invalid or expired authorization code.");
    return grant.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
    _codeVerifier?: string,
    redirectUri?: string,
    resource?: URL,
  ): Promise<OAuthTokens> {
    const now = this.now();
    const codeHash = hashSecret(code);
    const grant = await this.store.findCode(codeHash, client.client_id, now);
    if (!grant) throw new InvalidGrantError("Invalid or expired authorization code.");
    if (redirectUri !== undefined && redirectUri !== grant.redirectUri) {
      throw new InvalidGrantError("redirect_uri does not match the authorization request.");
    }
    if (!resourceMatches(resource, this.urls())) {
      throw new InvalidTargetError("Tokens are only issued for the eSpace Hubs MCP endpoint.");
    }
    const { tokens, issued } = this.issue(now);
    const redeemed = await this.store.redeemCode(codeHash, client.client_id, now, issued);
    if (!redeemed) throw new InvalidGrantError("Invalid or expired authorization code.");
    return { ...tokens, scope: redeemed.scopes.join(" ") };
  }

  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refreshToken: string,
    scopes?: string[],
    resource?: URL,
  ): Promise<OAuthTokens> {
    if (!resourceMatches(resource, this.urls())) {
      throw new InvalidTargetError("Tokens are only issued for the eSpace Hubs MCP endpoint.");
    }
    const asked = scopes && scopes.length > 0 ? scopes : [];
    const known = parseScopes(asked);
    if (known.length !== asked.length) throw new InvalidScopeError("Unknown scope requested.");
    const now = this.now();
    const { tokens, issued } = this.issue(now);
    // A refresh can't add scopes: the grant must already hold every one asked for.
    const grant = await this.store.rotateRefresh(hashSecret(refreshToken), client.client_id, now, issued, known);
    if (!grant) {
      throw new InvalidGrantError(
        known.length > 0
          ? "Invalid, expired or revoked refresh token, or it asks for scopes the user did not grant."
          : "Invalid, expired or revoked refresh token.",
      );
    }
    return { ...tokens, scope: grant.scopes.join(" ") };
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const grant = await this.store.findByAccess(hashSecret(token), this.now());
    if (!grant || !grant.accessExpiresAt) throw new InvalidGrantError("Invalid or expired access token.");
    return {
      token,
      clientId: grant.clientId,
      scopes: [...grant.scopes],
      expiresAt: Math.floor(grant.accessExpiresAt.getTime() / 1000),
      ...(grant.resource ? { resource: new URL(grant.resource) } : {}),
    };
  }

  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
    await this.store.revokeByToken(hashSecret(request.token), client.client_id, this.now());
  }

  // ─── consent (called by the website's consent page) ────────────────

  async describeRequest(requestId: string, user: ConsentUser | null = null): Promise<ConsentRequestView> {
    const grant = await this.store.findPending(hashSecret(requestId), this.now());
    if (!grant) throw requestNotFound();
    const client = await this.store.getClient(grant.clientId);
    return {
      clientName: grant.clientName,
      clientUri: typeof client?.client_uri === "string" ? client.client_uri : null,
      redirectHost: redirectHost(grant.redirectUri),
      requestedScopes: grant.requestedScopes,
      canShareTeam: grant.requestedScopes.includes("team:read") && user !== null && managesTeam(user),
      expiresAt: grant.expiresAt.toISOString(),
    };
  }

  /** Approve or deny; either way returns where to send the browser next. */
  async decideRequest(
    requestId: string,
    user: ConsentUser,
    decision: { approve: boolean; allowWrite: boolean; allowTeam?: boolean },
  ): Promise<{ redirectTo: string; grant: McpOAuthGrant }> {
    const now = this.now();
    const requestHash = hashSecret(requestId);
    const issuer = this.urls().issuer;
    if (!decision.approve) {
      const denied = await this.store.deny(requestHash, now);
      if (!denied) throw requestNotFound();
      return {
        redirectTo: clientRedirect(
          denied.redirectUri,
          { error: "access_denied", error_description: "The user declined.", state: denied.state },
          issuer,
        ),
        grant: denied,
      };
    }
    if (user.status !== "active") {
      throw new HttpError(403, "forbidden", "Only active accounts can connect an AI assistant.");
    }
    const pending = await this.store.findPending(requestHash, now);
    if (!pending) throw requestNotFound();
    const code = newSecret();
    const approved = await this.store.approve(requestHash, now, {
      userId: user._id,
      orgId: user.orgId,
      scopes: grantedScopes(pending.requestedScopes, decision.allowWrite, decision.allowTeam === true && managesTeam(user)),
      codeHash: code.hash,
      expiresAt: new Date(now.getTime() + CODE_TTL_MS),
    });
    if (!approved) throw requestNotFound();
    return {
      redirectTo: clientRedirect(approved.redirectUri, { code: code.plaintext, state: approved.state }, issuer),
      grant: approved,
    };
  }

  private issue(now: Date): { tokens: OAuthTokens; issued: IssuedTokens } {
    const access = newSecret(OAUTH_ACCESS_PREFIX);
    const refresh = newSecret(OAUTH_REFRESH_PREFIX);
    return {
      tokens: {
        access_token: access.plaintext,
        token_type: "Bearer",
        expires_in: ACCESS_TTL_SECONDS,
        refresh_token: refresh.plaintext,
      },
      issued: {
        accessHash: access.hash,
        refreshHash: refresh.hash,
        accessExpiresAt: new Date(now.getTime() + ACCESS_TTL_SECONDS * 1000),
        expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
      },
    };
  }
}
