/**
 * /api/v1/completion-plan/* — the signed-in user's own Goal Completion Plan.
 * Nobody else's can be read: there is no user id in any path.
 *
 *   GET    /                    the plan, its version and what can be planned
 *   POST   /draft               suggested actions for the chosen tiers; stores nothing
 *   PUT    /                    save the whole plan; 409 plan_changed when baseVersion is old
 *   PATCH  /actions/:actionId   tick or untick one action
 */

import { Router, type NextFunction, type Request, type Response } from "express";
import { getUsersCollection } from "../../db/collections.js";
import type { Session, User } from "../../db/types.js";
import { networkMeta, writeAudit } from "../../lib/audit.js";
import { HttpError } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { mongoMcpData, type DataOwner } from "../mcp/data.js";
import { draftPlanSchema, savePlanSchema, tickActionSchema } from "./schemas.js";
import { createPlanService, type PlanService } from "./service.js";
import { mongoPlanStore } from "./store.js";

export interface PlanRouterDeps {
  service: PlanService;
  loadUser: (session: Session) => Promise<User | null>;
  audit?: typeof writeAudit;
}

export function buildCompletionPlanRouter({ service, loadUser, audit = async () => {} }: PlanRouterDeps): Router {
  const handle = (body: (who: DataOwner, req: Request) => Promise<unknown>) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const session = req.session!; // requireAuth ran first
        const user = await loadUser(session);
        if (!user) throw new HttpError(401, "unauthenticated", "Login required.");
        res.json(await body({ orgId: session.orgId, userId: session.userId, user }, req));
      } catch (err) {
        next(err);
      }
    };

  const router = Router();
  router.use(requireAuth());
  router.get("/", handle((who) => service.read(who)));
  router.post("/draft", handle((who, req) => service.draft(who, draftPlanSchema.parse(req.body).targets)));
  router.put("/", handle(async (who, req) => {
    const { goals, baseVersion } = savePlanSchema.parse(req.body);
    const saved = await service.save(who, goals, baseVersion);
    await audit({
      orgId: who.orgId,
      actorUserId: who.userId,
      actorRole: req.session!.role,
      action: "completion_plan.save",
      targetType: "completion_plan",
      targetId: who.userId.toHexString(),
      before: null,
      after: { status: saved.status, goals: saved.goals.length },
      ...networkMeta(req),
    });
    return saved;
  }));
  router.patch("/actions/:actionId", handle((who, req) =>
    service.tick(who, String(req.params.actionId), tickActionSchema.parse(req.body).done)));
  return router;
}

export const completionPlanRouter = buildCompletionPlanRouter({
  service: createPlanService({ data: mongoMcpData, store: mongoPlanStore }),
  loadUser: async ({ userId, orgId }) => (await getUsersCollection()).findOne({ _id: userId, orgId }),
  audit: writeAudit,
});
