/**
 * MCP sign-in (OAuth), phase 4: the pure helpers, then the whole flow over
 * real HTTP — discovery, dynamic registration, authorize → consent →
 * code, PKCE token exchange, refresh rotation, revocation, and the MCP
 * endpoint accepting the issued token — against an in-memory grant store.
 */

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import { ObjectId } from "mongodb";
import type { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";
import { ALL_MCP_SCOPES, type McpOAuthGrant, type Session, type User } from "../../db/types.js";
import { errorHandler } from "../../middleware/error-handler.js";
import type { McpData } from "./data.js";
import {
  bearerChallenge,
  clientRedirect,
  grantedScopes,
  oauthUrls,
  parseScopes,
  redirectHost,
  resourceMatches,
  type OAuthUrls,
} from "./oauth-core.js";
import { McpOAuthProvider, type GrantStore } from "./oauth-provider.js";
import { buildOAuthConsentRouter, buildOAuthPublicRouter } from "./oauth-routes.js";
import { buildMcpHandler } from "./routes.js";
import { parseBearerToken, type McpPrincipal } from "./tokens.js";

// ─── pure helpers ────────────────────────────────────────────────────

test("oauth urls, scopes, resources and redirects", () => {
  const u = oauthUrls("https://hubs.example.com/");
  assert.equal(u.issuer, "https://hubs.example.com");
  assert.equal(u.resource, "https://hubs.example.com/api/v1/mcp");
  assert.equal(u.resourceMetadata, "https://hubs.example.com/.well-known/oauth-protected-resource/api/v1/mcp");
  assert.equal(u.consent, "https://hubs.example.com/oauth/mcp");

  assert.deepEqual(parseScopes("goals:write  junk goals:read"), ["goals:read", "goals:write"]);
  assert.deepEqual(parseScopes(undefined), []);
  assert.deepEqual(grantedScopes(["goals:read", "goals:write"], true), ["goals:read", "goals:write"]);
  assert.deepEqual(grantedScopes(["goals:read", "goals:write"], false), ["goals:read"]);
  assert.deepEqual(grantedScopes(["goals:read"], true), ["goals:read"]);
  assert.deepEqual(grantedScopes([...ALL_MCP_SCOPES], true, true), [...ALL_MCP_SCOPES]);
  assert.deepEqual(grantedScopes([...ALL_MCP_SCOPES], false, true), ["goals:read", "team:read"]);
  assert.deepEqual(grantedScopes(["goals:read", "goals:write"], true, true), ["goals:read", "goals:write"]);

  assert.equal(resourceMatches(undefined, u), true);
  assert.equal(resourceMatches("https://hubs.example.com/api/v1/mcp/", u), true);
  assert.equal(resourceMatches(new URL("https://evil.example.com/api/v1/mcp"), u), false);

  const r = new URL(clientRedirect("https://claude.ai/cb?x=1", { code: "c", state: null }, u.issuer));
  assert.equal(r.searchParams.get("code"), "c");
  assert.equal(r.searchParams.get("x"), "1");
  assert.equal(r.searchParams.has("state"), false);
  assert.equal(r.searchParams.get("iss"), u.issuer);
  assert.equal(redirectHost("https://claude.ai/api/mcp/auth_callback"), "claude.ai");

  assert.match(bearerChallenge(u, false), /resource_metadata="https:\/\/hubs\.example\.com\/\.well-known\/oauth-protected-resource\/api\/v1\/mcp"/);
  assert.match(bearerChallenge(u, true), /error="invalid_token"/);
});

test("bearer parsing accepts personal and OAuth access tokens only", () => {
  const body = "a".repeat(43);
  assert.equal(parseBearerToken(`Bearer esh_mco_${body}`), `esh_mco_${body}`);
  assert.equal(parseBearerToken(`Bearer esh_mcp_${body}`), `esh_mcp_${body}`);
  assert.equal(parseBearerToken(`Bearer esh_mcr_${body}`), null);
});

// ─── in-memory store ────────────────────────────────────────────────

function memoryStore() {
  const clients = new Map<string, OAuthClientInformationFull>();
  const grants: McpOAuthGrant[] = [];
  const live = (g: McpOAuthGrant, now: Date) => g.expiresAt.getTime() > now.getTime();
  const store: GrantStore = {
    async getClient(id) { return clients.get(id); },
    async saveClient(info) { clients.set(info.client_id, info); },
    async insertGrant(g) { grants.push({ ...g, _id: new ObjectId() }); },
    async findPending(h, now) { return grants.find((g) => g.requestHash === h && g.stage === "pending" && live(g, now)) ?? null; },
    async approve(h, now, set) {
      const g = grants.find((x) => x.requestHash === h && x.stage === "pending" && live(x, now));
      if (!g) return null;
      Object.assign(g, { stage: "code", ...set, approvedAt: now, requestHash: null });
      return g;
    },
    async deny(h, now) {
      const i = grants.findIndex((x) => x.requestHash === h && x.stage === "pending" && live(x, now));
      return i < 0 ? null : grants.splice(i, 1)[0]!;
    },
    async findCode(h, clientId, now) {
      return grants.find((g) => g.codeHash === h && g.clientId === clientId && g.stage === "code" && !g.revokedAt && live(g, now)) ?? null;
    },
    async redeemCode(h, clientId, now, t) {
      const g = await store.findCode(h, clientId, now);
      if (!g) return null;
      Object.assign(g, { stage: "active", codeHash: null, ...t });
      return g;
    },
    async rotateRefresh(h, clientId, now, t, required) {
      const g = grants.find((x) => x.refreshHash === h && x.clientId === clientId && x.stage === "active" && !x.revokedAt && live(x, now) && required.every((s) => x.scopes.includes(s)));
      if (!g) return null;
      Object.assign(g, t);
      return g;
    },
    async findByAccess(h, now) {
      return grants.find((g) => g.accessHash === h && g.stage === "active" && !g.revokedAt && (g.accessExpiresAt?.getTime() ?? 0) > now.getTime() && live(g, now)) ?? null;
    },
    async revokeByToken(h, clientId, now) {
      const g = grants.find((x) => x.clientId === clientId && !x.revokedAt && (x.accessHash === h || x.refreshHash === h));
      if (g) g.revokedAt = now;
    },
  };
  return { store, grants, clients };
}

// ─── the flow over HTTP ─────────────────────────────────────────────

const user = { _id: new ObjectId(), orgId: new ObjectId(), status: "active", role: "dev", roles: ["dev"] } as unknown as User;

async function startServer(consentUser: User = user) {
  const { store, grants } = memoryStore();
  let urls: OAuthUrls = oauthUrls("http://127.0.0.1");
  const provider = new McpOAuthProvider(store, () => urls);
  const audits: string[] = [];

  const app = express();
  app.use(buildOAuthPublicRouter(provider, () => urls, { rateLimit: false }) as unknown as express.RequestHandler);
  app.use(express.json() as unknown as express.RequestHandler);
  app.use((req, _res, next) => {
    if (req.headers["x-test-user"] === "1") {
      req.session = { _id: "s", userId: user._id, orgId: user.orgId, role: "dev", totpVerified: true, totpEnrolled: true, emailVerified: true } as unknown as Session;
    }
    next();
  });
  app.use(
    "/api/v1/oauth",
    buildOAuthConsentRouter({
      provider,
      loadUser: async (req) => (req.session ? consentUser : null),
      audit: async (e) => { audits.push(e.action); },
    }) as unknown as express.RequestHandler,
  );
  const data = {
    goalTree: async () => ({ l1s: [], assigned: [], updatedAt: null }),
    goalHealth: async () => ({ groups: [], summary: {} }),
    countUnreadNotifications: async () => 0,
  } as unknown as McpData;
  const mcp = buildMcpHandler({
    resolvePrincipal: async (auth) => {
      const token = parseBearerToken(auth);
      if (!token) return null;
      const info = await provider.verifyAccessToken(token).catch(() => null);
      if (!info) return null;
      return { userId: user._id, orgId: user.orgId, user, tokenId: new ObjectId(), scopes: info.scopes } as McpPrincipal;
    },
    data,
    audit: async () => {},
    oauthUrls: () => urls,
  });
  app.post("/api/v1/mcp", (req, res, next) => { void mcp(req, res, next); });
  app.use(errorHandler as unknown as express.ErrorRequestHandler);

  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  urls = oauthUrls(origin);
  return { origin, urls, grants, audits, close: () => new Promise((r) => server.close(r)) };
}

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

const form = (body: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(body).toString(),
});

const asUser = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json", "x-test-user": "1" },
  body: JSON.stringify(body),
});

async function register(origin: string) {
  const res = await fetch(`${origin}/api/v1/oauth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Claude",
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  assert.equal(res.status, 201);
  return (await res.json()) as { client_id: string; client_secret?: string };
}

async function authorize(srv: { origin: string; urls: OAuthUrls }, clientId: string, challenge: string, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "st-1",
    scope: "goals:read goals:write",
    resource: srv.urls.resource,
    ...extra,
  });
  const res = await fetch(`${srv.origin}/api/v1/oauth/authorize?${q}`, { redirect: "manual" });
  assert.equal(res.status, 302);
  return new URL(res.headers.get("location")!);
}

test("discovery documents point at this server", async () => {
  const srv = await startServer();
  const prm = (await (await fetch(`${srv.origin}/.well-known/oauth-protected-resource/api/v1/mcp`)).json()) as { resource: string; authorization_servers: string[] };
  assert.equal(prm.resource, `${srv.origin}/api/v1/mcp`);
  assert.deepEqual(prm.authorization_servers, [srv.origin]);
  const viaApi = (await (await fetch(`${srv.origin}/api/v1/oauth/metadata/protected-resource`)).json()) as { resource: string };
  assert.equal(viaApi.resource, prm.resource);

  const as = (await (await fetch(`${srv.origin}/.well-known/oauth-authorization-server`)).json()) as Record<string, unknown>;
  assert.equal(as.issuer, srv.origin);
  assert.equal(as.token_endpoint, `${srv.origin}/api/v1/oauth/token`);
  assert.equal(as.registration_endpoint, `${srv.origin}/api/v1/oauth/register`);
  assert.deepEqual(as.code_challenge_methods_supported, ["S256"]);

  const unauth = await fetch(`${srv.origin}/api/v1/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(unauth.status, 401);
  assert.match(unauth.headers.get("www-authenticate") ?? "", new RegExp(`resource_metadata="${srv.urls.resourceMetadata}"`));
  await srv.close();
});

test("register → authorize → consent → token → MCP call → refresh → revoke", async () => {
  const srv = await startServer();
  const client = await register(srv.origin);
  const { verifier, challenge } = pkce();

  const consent = await authorize(srv, client.client_id, challenge);
  assert.equal(`${consent.origin}${consent.pathname}`, srv.urls.consent);
  const request = consent.searchParams.get("request")!;

  // The consent page needs a signed-in user.
  const anon = await fetch(`${srv.origin}/api/v1/oauth/requests/describe`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ request }) });
  assert.equal(anon.status, 401);
  const info = (await (await fetch(`${srv.origin}/api/v1/oauth/requests/describe`, asUser({ request }))).json()) as { clientName: string; redirectHost: string; requestedScopes: string[] };
  assert.equal(info.clientName, "Claude");
  assert.equal(info.redirectHost, "claude.ai");
  assert.deepEqual(info.requestedScopes, ["goals:read", "goals:write"]);

  const decided = (await (await fetch(`${srv.origin}/api/v1/oauth/requests/decide`, asUser({ request, approve: true, allowWrite: false }))).json()) as { redirectTo: string };
  const back = new URL(decided.redirectTo);
  assert.equal(back.host, "claude.ai");
  assert.equal(back.searchParams.get("state"), "st-1");
  assert.equal(back.searchParams.get("iss"), srv.origin);
  const code = back.searchParams.get("code")!;
  assert.deepEqual(srv.audits, ["mcp.oauth_approve"]);

  // The request id is single-use.
  const again = await fetch(`${srv.origin}/api/v1/oauth/requests/decide`, asUser({ request, approve: true }));
  assert.equal(again.status, 404);

  // A wrong PKCE verifier is refused and does not burn the code.
  const bad = await fetch(`${srv.origin}/api/v1/oauth/token`, form({ grant_type: "authorization_code", client_id: client.client_id, code, code_verifier: pkce().verifier, redirect_uri: "https://claude.ai/api/mcp/auth_callback" }));
  assert.equal(bad.status, 400);

  const tokRes = await fetch(`${srv.origin}/api/v1/oauth/token`, form({ grant_type: "authorization_code", client_id: client.client_id, code, code_verifier: verifier, redirect_uri: "https://claude.ai/api/mcp/auth_callback", resource: srv.urls.resource }));
  assert.equal(tokRes.status, 200);
  const tokens = (await tokRes.json()) as { access_token: string; refresh_token: string; expires_in: number; scope: string; token_type: string };
  assert.match(tokens.access_token, /^esh_mco_/);
  assert.match(tokens.refresh_token, /^esh_mcr_/);
  assert.equal(tokens.expires_in, 3600);
  assert.equal(tokens.scope, "goals:read");
  assert.equal(srv.grants[0]!.accessHash !== null && !JSON.stringify(srv.grants).includes(tokens.access_token), true);

  // A code is redeemed once.
  const reuse = await fetch(`${srv.origin}/api/v1/oauth/token`, form({ grant_type: "authorization_code", client_id: client.client_id, code, code_verifier: verifier }));
  assert.equal(reuse.status, 400);
  assert.equal(((await reuse.json()) as { error: string }).error, "invalid_grant");

  // The access token works on the MCP endpoint, read-only as granted.
  const call = await fetch(`${srv.origin}/api/v1/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${tokens.access_token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } } }),
  });
  assert.equal(call.status, 200);

  // Refresh rotates both tokens; the old refresh token is dead.
  const refRes = await fetch(`${srv.origin}/api/v1/oauth/token`, form({ grant_type: "refresh_token", client_id: client.client_id, refresh_token: tokens.refresh_token }));
  assert.equal(refRes.status, 200);
  const next = (await refRes.json()) as { access_token: string; refresh_token: string };
  assert.notEqual(next.access_token, tokens.access_token);
  const stale = await fetch(`${srv.origin}/api/v1/oauth/token`, form({ grant_type: "refresh_token", client_id: client.client_id, refresh_token: tokens.refresh_token }));
  assert.equal(stale.status, 400);
  const oldAccess = await fetch(`${srv.origin}/api/v1/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${tokens.access_token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(oldAccess.status, 401);
  assert.match(oldAccess.headers.get("www-authenticate") ?? "", /error="invalid_token"/);

  // A refresh can't widen scopes.
  const widen = await fetch(`${srv.origin}/api/v1/oauth/token`, form({ grant_type: "refresh_token", client_id: client.client_id, refresh_token: next.refresh_token, scope: "goals:read goals:write" }));
  assert.equal(widen.status, 400);

  // Revoking ends the grant.
  const rev = await fetch(`${srv.origin}/api/v1/oauth/revoke`, form({ client_id: client.client_id, token: next.refresh_token }));
  assert.equal(rev.status, 200);
  assert.ok(srv.grants[0]!.revokedAt);
  await srv.close();
});

test("approving with changes allowed grants write; denying returns access_denied", async () => {
  const srv = await startServer();
  const client = await register(srv.origin);

  const a = pkce();
  const req1 = (await authorize(srv, client.client_id, a.challenge)).searchParams.get("request")!;
  const ok = (await (await fetch(`${srv.origin}/api/v1/oauth/requests/decide`, asUser({ request: req1, approve: true, allowWrite: true }))).json()) as { redirectTo: string };
  const code = new URL(ok.redirectTo).searchParams.get("code")!;
  const tok = (await (await fetch(`${srv.origin}/api/v1/oauth/token`, form({ grant_type: "authorization_code", client_id: client.client_id, code, code_verifier: a.verifier }))).json()) as { scope: string };
  assert.equal(tok.scope, "goals:read goals:write");

  const b = pkce();
  const req2 = (await authorize(srv, client.client_id, b.challenge, { scope: "unknown" })).searchParams.get("request")!;
  const desc = (await (await fetch(`${srv.origin}/api/v1/oauth/requests/describe`, asUser({ request: req2 }))).json()) as { requestedScopes: string[] };
  assert.deepEqual(desc.requestedScopes, [...ALL_MCP_SCOPES]);
  const no = (await (await fetch(`${srv.origin}/api/v1/oauth/requests/decide`, asUser({ request: req2, approve: false }))).json()) as { redirectTo: string };
  const back = new URL(no.redirectTo);
  assert.equal(back.searchParams.get("error"), "access_denied");
  assert.equal(back.searchParams.get("state"), "st-1");
  assert.equal(back.searchParams.has("code"), false);
  assert.deepEqual(srv.audits, ["mcp.oauth_approve", "mcp.oauth_deny"]);
  await srv.close();
});

test("team access: offered to and granted to managers only", async () => {
  const scope = ALL_MCP_SCOPES.join(" ");
  for (const [roles, offered, granted] of [
    [["manager"], true, "goals:read team:read"],
    [["dev"], false, "goals:read"],
  ] as const) {
    const srv = await startServer({ ...user, role: roles[0], roles: [...roles] } as User);
    const client = await register(srv.origin);
    const p = pkce();
    const request = (await authorize(srv, client.client_id, p.challenge, { scope })).searchParams.get("request")!;
    const desc = (await (await fetch(`${srv.origin}/api/v1/oauth/requests/describe`, asUser({ request }))).json()) as { canShareTeam: boolean };
    assert.equal(desc.canShareTeam, offered);
    const ok = (await (await fetch(`${srv.origin}/api/v1/oauth/requests/decide`, asUser({ request, approve: true, allowTeam: true }))).json()) as { redirectTo: string };
    const code = new URL(ok.redirectTo).searchParams.get("code")!;
    const tok = (await (await fetch(`${srv.origin}/api/v1/oauth/token`, form({ grant_type: "authorization_code", client_id: client.client_id, code, code_verifier: p.verifier }))).json()) as { scope: string };
    assert.equal(tok.scope, granted);
    await srv.close();
  }
});

test("authorize refuses another resource and an unregistered redirect", async () => {
  const srv = await startServer();
  const client = await register(srv.origin);
  const back = await authorize(srv, client.client_id, pkce().challenge, { resource: "https://other.example.com/mcp" });
  assert.equal(back.host, "claude.ai");
  assert.equal(back.searchParams.get("error"), "invalid_target");

  const q = new URLSearchParams({
    response_type: "code", client_id: client.client_id, redirect_uri: "https://evil.example.com/cb",
    code_challenge: pkce().challenge, code_challenge_method: "S256",
  });
  const res = await fetch(`${srv.origin}/api/v1/oauth/authorize?${q}`, { redirect: "manual" });
  assert.equal(res.status, 400);
  assert.equal(srv.grants.length, 0);
  await srv.close();
});
