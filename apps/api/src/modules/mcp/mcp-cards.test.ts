/**
 * In-chat cards: every card is served as an MCP Apps page, tools point at
 * cards that exist, and results stay plain JSON for apps without cards.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { User } from "../../db/types.js";
import type { GoalHealth, GoalTreeView, McpData } from "./data.js";
import { gradesView } from "./review-tools.js";
import { createMcpServer } from "./server.js";
import type { McpManagerActions } from "./manager-actions.js";
import type { McpPrincipal } from "./tokens.js";
import type { McpWrites } from "./writes.js";

const now = new Date("2026-12-21T12:00:00Z");

async function connect(scopes: McpPrincipal["scopes"], role = "dev") {
  const principal: McpPrincipal = {
    tokenId: new ObjectId(),
    userId: new ObjectId(),
    orgId: new ObjectId(),
    scopes,
    user: { status: "active", role, roles: [role] } as unknown as User,
  } as McpPrincipal;
  const data = {
    goalTree: async () => ({ l1s: [], assigned: [], updatedAt: null }),
    goalHealth: async () => ({ groups: [], summary: {} }) as unknown as GoalHealth,
    countUnreadNotifications: async () => 2,
    team: {},
    myGrades: async () => ({ grades: [], history: null, current: null }),
  } as unknown as McpData;
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, {
    now: () => now,
    audit: async () => {},
    writes: {} as McpWrites,
    manager: {} as McpManagerActions,
  });
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

type UiMeta = { ui?: { resourceUri?: string; prefersBorder?: boolean } } | undefined;

test("every tool's card is a page the server serves, and every page is used", async () => {
  // A manager with every scope sees every tool.
  const client = await connect(["goals:read", "goals:write", "team:read", "team:write"], "manager");
  const { resources } = await client.listResources();
  const { tools } = await client.listTools();
  const linked = tools.map((t) => (t._meta as UiMeta)?.ui?.resourceUri).filter((u): u is string => !!u);
  assert.ok(linked.length > 0);
  assert.deepEqual([...new Set(linked)].sort(), resources.map((r) => r.uri).sort());

  for (const { uri } of resources) {
    const { contents } = await client.readResource({ uri });
    const page = contents[0] as { mimeType?: string; text: string; _meta?: UiMeta };
    assert.equal(page.mimeType, "text/html;profile=mcp-app");
    assert.equal((page._meta as UiMeta)?.ui?.prefersBorder, false);
    // The chat's sandbox blocks other origins, so a page must carry everything it needs.
    assert.doesNotMatch(page.text, /<(?:script|link|img)[^>]+(?:src|href)=/i);
    // One script block: a stray "</script" in the bundle would cut it short.
    assert.equal(page.text.match(/<\/script/gi)?.length, 1);
  }
});

test("grades carry the goal's title, or null once the goal is gone", () => {
  const grade = { tier: "achieved", note: "", gradedBy: null, gradedAt: "2026-12-01", periodKey: "2026", eventId: null, ack: null };
  const tree = {
    l1s: [{ id: "o1", title: "Delivery", l2s: [{ id: "g1", title: "Ship the API" }] }],
    assigned: [],
    updatedAt: null,
  } as unknown as GoalTreeView;
  const out = gradesView({ grades: [{ ...grade, goalId: "g1" }, { ...grade, goalId: "old" }], history: null, current: null }, tree);
  assert.deepEqual(out.grades.map((g) => g.title), ["Ship the API", null]);
});

test("results stay JSON text, with card info only in _meta", async () => {
  for (const [scopes, role, canWrite, canWriteTeam] of [
    [["goals:read"], "dev", false, false],
    [["goals:read", "goals:write"], "dev", true, false],
    [["goals:read", "goals:write", "team:read"], "manager", true, false],
    [["goals:read", "goals:write", "team:read", "team:write"], "manager", true, true],
  ] as const) {
    const client = await connect([...scopes], role);
    const out = await client.callTool({ name: "whats_next", arguments: {} });
    const content = out.content as Array<{ type: string; text: string }>;
    assert.equal(content.length, 1);
    assert.deepEqual(JSON.parse(content[0]!.text), {
      actions: [{ goalId: null, goalTitle: null, kind: "notifications", group: "other", message: "2 unread notifications." }],
      more: 0,
      groups: { overdue: 0, due_soon: 0, other: 1 },
    });
    const info = (out._meta as Record<string, { canWrite: boolean; canWriteTeam: boolean; at: number }>)["espace-hubs/card"]!;
    assert.equal(info.canWrite, canWrite);
    assert.equal(info.canWriteTeam, canWriteTeam);
    assert.equal(info.at, now.getTime());
  }
});
