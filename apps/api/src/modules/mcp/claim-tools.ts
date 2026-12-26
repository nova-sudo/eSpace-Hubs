/**
 * What the user says about a goal the app measures by itself, for their
 * manager to confirm (modules/goal-claims): a part no tool shows, an
 * explanation of the number, or a defect that wasn't theirs.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { HttpError } from "../../middleware/error-handler.js";
import { checkClaim } from "../goal-claims/claims.js";
import type { McpData } from "./data.js";
import type { McpPrincipal } from "./tokens.js";
import { findGoal } from "./tree-edit.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const REMOVES = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

export function registerClaimReadTools(server: McpServer, principal: McpPrincipal, data: McpData, run: Run): void {
  const claims = data.claims?.bind(data);
  if (!claims) return;
  server.registerTool(
    "list_claims",
    {
      title: "My claims",
      description:
        "What the user asked their manager to confirm about goals measured from connected tools, newest first, with the answer: pending, confirmed or declined and why.",
      inputSchema: { goal_id: z.string().min(1).max(200).optional() },
      annotations: READ_ONLY,
    },
    run("list_claims", async ({ goal_id }: { goal_id?: string }) => {
      const [list, tree] = await Promise.all([claims(principal, goal_id), data.goalTree(principal)]);
      const all = [...tree.l1s, ...tree.assigned];
      return { claims: list.map((c) => ({ ...c, goal: findGoal(all, c.goalId)?.title ?? null })) };
    }),
  );
}

export function registerClaimWriteTools(server: McpServer, principal: McpPrincipal, data: McpData, writes: McpWrites, run: Run): void {
  const addClaim = writes.addClaim?.bind(writes);
  if (addClaim) {
    server.registerTool(
      "add_claim",
      {
        title: "Ask my manager to confirm something",
        description:
          'Send the user\'s manager something the app can\'t see about a goal it measures by itself. kind "part": a part no tool shows, such as on-call cover, hours saved or preventive actions (subject is its id from get_goal\'s howToLog.claims.parts). kind "explanation": why the number is what it is. kind "defect": a fix counted against the user wasn\'t for a defect of theirs (subject is the address of the pull request that fixed it). It never changes the number by itself; a defect stops counting once the manager confirms. Use the user\'s own words, and a link that backs them up when they have one. Saying the same thing again replaces the one still waiting.',
        inputSchema: {
          goal_id: z.string().min(1).max(200),
          kind: z.enum(["part", "explanation", "defect"]),
          subject: z.string().trim().max(2_000).optional(),
          text: z.string().trim().min(1).max(2_000),
          url: z.string().trim().max(2_000).optional().describe("A link that shows it."),
        },
        annotations: ADDS,
      },
      run("add_claim", async (a: { goal_id: string; kind: "part" | "explanation" | "defect"; subject?: string; text: string; url?: string }) => {
        const tree = await data.goalTree(principal);
        const goal = findGoal([...tree.l1s, ...tree.assigned], a.goal_id);
        if (!goal) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
        const input = { goalId: a.goal_id, kind: a.kind, subject: a.subject, text: a.text, url: a.url };
        // Checked here too, so a rehearsal refuses what the save would.
        checkClaim(await data.goalSpec(principal, a.goal_id), input);
        const out = await addClaim(principal, input);
        return {
          saved: true, id: out.claim.id, goal: goal.title, about: out.claim.subjectLabel, status: out.claim.status, sentTo: out.sentTo,
          ...(out.sentTo ? {} : { note: "No manager is set for this user, so nobody can confirm it yet. It waits for whoever becomes their manager." }),
        };
      }),
    );
  }

  const withdrawClaim = writes.withdrawClaim?.bind(writes);
  if (withdrawClaim) {
    server.registerTool(
      "withdraw_claim",
      {
        title: "Take a claim back",
        description: "Take back something the user asked their manager to confirm (ids from list_claims). A confirmed one stays.",
        inputSchema: { claim_id: z.string().min(1).max(64) },
        annotations: REMOVES,
      },
      run("withdraw_claim", async ({ claim_id }: { claim_id: string }) => {
        const mine = (await data.claims?.(principal))?.find((c) => c.id === claim_id);
        if (!mine) throw new HttpError(404, "not_found", "No claim with that id. Use list_claims to find it.");
        if (mine.status === "confirmed") throw new HttpError(409, "already_confirmed", "Your manager confirmed this, so it stays.");
        const gone = await withdrawClaim(principal, claim_id);
        return { withdrawn: true, about: gone.subjectLabel, text: gone.text };
      }),
    );
  }
}
