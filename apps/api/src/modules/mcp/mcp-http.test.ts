/**
 * The MCP endpoint over real HTTP: stateless Streamable HTTP, bearer
 * auth, and a real SDK client — with the token lookup and data stubbed.
 */

import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { User } from "../../db/types.js";
import type { McpData } from "./data.js";
import { buildMcpHandler } from "./routes.js";
import type { McpPrincipal } from "./tokens.js";

const GOOD = "esh_mcp_" + "a".repeat(43);

const principal: McpPrincipal = {
  userId: new ObjectId(),
  orgId: new ObjectId(),
  user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
  tokenId: new ObjectId(),
  scopes: ["goals:read"],
};

const empty = async () => [];
const data = {
  goalTree: async () => ({ l1s: [], assigned: [], updatedAt: null }),
  goalHealth: async () => ({ groups: [], summary: {} }),
  goalDetail: async () => ({}),
  goalSpec: async () => null,
  listEvidence: empty,
  listSnapshots: empty,
  listNotifications: empty,
  countUnreadNotifications: async () => 3,
  listPastCycles: empty,
} as unknown as McpData;

async function startServer() {
  const clients: Array<string | null> = [];
  const app = express();
  app.use(express.json() as unknown as express.RequestHandler);
  const handler = buildMcpHandler({
    resolvePrincipal: async (auth, clientName) => {
      clients.push(clientName);
      return auth === `Bearer ${GOOD}` ? principal : null;
    },
    data,
    audit: async () => {},
  });
  app.post("/mcp", (req, res, next) => {
    void handler(req, res, next);
  });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  return { url, clients, close: () => new Promise((r) => server.close(r)) };
}

test("a client with a valid token initializes, lists tools and calls one over HTTP", async () => {
  const srv = await startServer();
  const client = new Client({ name: "http-test", version: "1.0" });
  await client.connect(
    new StreamableHTTPClientTransport(srv.url, {
      requestInit: { headers: { Authorization: `Bearer ${GOOD}` } },
    }),
  );
  const { tools } = await client.listTools();
  assert.equal(tools.length, 13);
  const res = (await client.callTool({ name: "whats_next", arguments: {} })) as {
    content: Array<{ text: string }>;
  };
  const body = JSON.parse(res.content[0]!.text) as { actions: Array<{ message: string }> };
  assert.equal(body.actions[0]!.message, "3 unread notifications.");
  assert.equal(srv.clients[0], "http-test 1.0");
  await client.close();
  await srv.close();
});

test("a missing or wrong token gets 401 with a Bearer challenge", async () => {
  const srv = await startServer();
  const res = await fetch(srv.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: "Bearer esh_mcp_wrong",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate") ?? "", /^Bearer /);
  const body = (await res.json()) as { error: { message: string } };
  assert.match(body.error.message, /Settings, AI assistants/);
  await srv.close();
});
