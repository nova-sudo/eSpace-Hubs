/**
 * The MCP endpoint over real HTTP: stateless Streamable HTTP, bearer
 * auth, and a real SDK client — with the token lookup and data stubbed.
 */

import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { User } from "../../db/types.js";
import type { McpData } from "./data.js";
import type { McpAgents } from "./agents.js";
import { buildMcpHandler, type McpHandlerDeps } from "./routes.js";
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

async function startServer(extra: Partial<McpHandlerDeps> = {}) {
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
    ...extra,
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
  assert.equal(tools.length, 14);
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

/**
 * A stand-in for Next's rewrite proxy, which fronts the API in the split
 * deploy: an upstream that sends nothing for `idleMs` is cut off, and the
 * caller gets a bare 500 (next/dist/server/lib/router-utils/proxy-request.js).
 */
async function startIdleProxy(target: URL, idleMs: number) {
  const server = http.createServer((req, res) => {
    const upstream = http.request(
      { host: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.setTimeout(idleMs, () => upstream.destroy());
    upstream.on("error", () => {
      if (!res.headersSent) res.statusCode = 500;
      res.end("Internal Server Error");
    });
    req.pipe(upstream);
  });
  server.listen(0);
  await new Promise((r) => server.once("listening", r));
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  return { url, close: () => new Promise((r) => server.close(r)) };
}

test("a tool that outlasts the proxy's idle limit still answers through it", async () => {
  const idleMs = 300;
  const srv = await startServer({
    keepAliveMs: 50,
    data: {
      ...data,
      goalTree: async () => ({
        l1s: [{ id: "l1", title: "Growth", l2s: [{ id: "g1", title: "PDP" }] }],
        assigned: [],
        updatedAt: null,
      }),
    } as unknown as McpData,
    agents: {
      compose: async () => {
        await new Promise((r) => setTimeout(r, idleMs * 4));
        return {
          spec: { goalId: "g1", kind: "manual", widget: "COMPOSED" },
          seeded: false,
          unrepresented: ["slow but complete"],
        };
      },
    } as unknown as McpAgents,
  });
  const proxy = await startIdleProxy(srv.url, idleMs);
  const client = new Client({ name: "http-test", version: "1.0" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(proxy.url, {
        requestInit: { headers: { Authorization: `Bearer ${GOOD}` } },
      }),
    );
    const res = (await client.callTool({
      name: "preview_tracker",
      arguments: { goal_id: "g1", mode: "describe", description: "track my plan" },
    })) as { isError?: boolean; content: Array<{ text: string }> };
    assert.ok(!res.isError, res.content[0]?.text);
    const body = JSON.parse(res.content[0]!.text) as { notCovered: string[] };
    assert.deepEqual(body.notCovered, ["slow but complete"]);
  } finally {
    await client.close();
    await proxy.close();
    await srv.close();
  }
});
