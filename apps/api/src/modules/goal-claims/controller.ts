/** HTTP for claims (./service.ts). The person's own; the manager's half is in modules/manager. */

import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { networkMeta, type AuditActor } from "../../lib/audit.js";
import { HttpError } from "../../middleware/error-handler.js";
import { addClaim, listMyClaims, withdrawClaim } from "./service.js";

const claimBody = z
  .object({
    goalId: z.string().min(1).max(200),
    kind: z.enum(["part", "explanation", "defect"]),
    subject: z.string().max(300).optional(),
    subjectLabel: z.string().max(1_000).optional(),
    text: z.string().max(4_000),
    url: z.string().max(2_000).nullish(),
  })
  .strict();

function actorOf(req: Request): AuditActor {
  if (!req.session) throw new HttpError(401, "unauthenticated", "Login required.");
  const { orgId, userId, role } = req.session;
  return { orgId, userId, role, ...networkMeta(req) };
}

const handle = (body: (req: Request) => Promise<unknown>): RequestHandler =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await body(req));
    } catch (err) {
      next(err);
    }
  };

export const listClaimsHandler = handle(async (req) => {
  const { orgId, userId } = actorOf(req);
  return { claims: await listMyClaims(orgId, userId) };
});

export const addClaimHandler = handle(async (req) => addClaim(actorOf(req), claimBody.parse(req.body)));

export const withdrawClaimHandler = handle(async (req) => {
  await withdrawClaim(actorOf(req), String(req.params.id ?? ""));
  return { ok: true };
});
