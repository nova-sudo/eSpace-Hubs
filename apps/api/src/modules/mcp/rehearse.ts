/**
 * Would this change be accepted? Runs the tool's own code against a write
 * layer that stops at the first save, so a call is judged by exactly the
 * checks it will meet and none are written twice. The website's agent asks
 * this before it asks the person: a call that can't work goes back to the
 * model and never becomes a confirmation (agent/run.ts).
 *
 * Nothing is stored and no audit row is written.
 */

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { HttpError } from "../../middleware/error-handler.js";
import { goalsUpsertSchema } from "../goals/schemas.js";
import type { McpData } from "./data.js";
import type { McpManagerActions } from "./manager-actions.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";
import type { McpWrites, TreeEditResult } from "./writes.js";

/** Thrown in place of the first save. */
class WouldSave extends Error {}

/** The writes `real` offers, each stopping where it would store something. */
function dryWrites(real: McpWrites, data: McpData, reached: () => void): McpWrites {
  const save = (): never => {
    reached();
    throw new WouldSave();
  };
  // The few writes that say what they found, and so refuse by themselves.
  const looks: Partial<McpWrites> = {
    async editTree<T>(p: McpPrincipal, edit: (l1s: never) => TreeEditResult<T>): Promise<T> {
      const out = edit(structuredClone((await data.goalTree(p)).l1s) as never);
      goalsUpsertSchema.parse({ l1s: out.l1s });
      return save();
    },
    async removeTracker(p, goalId) {
      return (await data.goalSpec(p, goalId)) ? save() : { deleted: false };
    },
    async changePlan(p, change) {
      change((await data.guided?.(p))?.plan);
      return save();
    },
    async tickPlanAction(p, actionId) {
      const goals = (await data.guided?.(p))?.plan?.goals ?? [];
      return goals.some((g) => g.actions.some((a) => a.id === actionId)) ? save() : false;
    },
  };
  return new Proxy(real, {
    get: (target, key) => {
      if (!(key in target)) return undefined;
      return looks[key as keyof McpWrites] ?? (async () => save());
    },
  });
}

const missing = (what: string) => new HttpError(404, "not_found", `No ${what} with that id.`);

/** The manager's reads as they are, and each write stopping where it would store something. */
function dryManager(real: McpManagerActions, reached: () => void): McpManagerActions {
  const save = (): never => {
    reached();
    throw new WouldSave();
  };
  const findNote = async (p: McpPrincipal, userId: string, noteId: string | null) => {
    const { notes } = await real.notes(p, userId);
    if (noteId && !notes.some((n) => n.id === noteId)) throw missing("note");
  };
  return {
    ...real,
    decide: async () => save(),
    grade: async () => save(),
    assign: async () => save(),
    decideClaim: async () => save(),
    setPolicy: async () => save(),
    removePolicy: async () => save(),
    async saveNote(p, userId, noteId) {
      await findNote(p, userId, noteId);
      return save();
    },
    async removeNote(p, userId, noteId) {
      await findNote(p, userId, noteId);
      return save();
    },
    async archiveSharedGoal(p, id) {
      if (!(await real.sharedGoals(p)).some((g) => g.id === id)) throw missing("shared goal");
      return save();
    },
  };
}

/** Why the call would be refused, in the tool's own words, or null when it would be saved. */
export async function rehearse(
  { principal, data, writes, manager, now }: { principal: McpPrincipal; data: McpData; writes: McpWrites; manager?: McpManagerActions; now?: () => Date },
  name: string,
  args: Record<string, unknown>,
): Promise<string | null> {
  let wouldSave = false;
  const reached = () => {
    wouldSave = true;
  };
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, {
    audit: async () => {},
    writes: dryWrites(writes, data, reached),
    ...(manager ? { manager: dryManager(manager, reached) } : {}),
    ...(now ? { now } : {}),
  });
  const client = new Client({ name: "rehearsal", version: "1.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  try {
    const result = (await client.callTool({ name, arguments: args })) as CallToolResult;
    if (wouldSave || !result.isError) return null;
    return result.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") || "It would not be accepted.";
  } finally {
    await client.close();
    await server.close();
  }
}
