/**
 * /api/v1/goal-claims/* router: what the signed-in person says about their
 * own automatic goals.
 *
 *   GET    /      my claims, newest first
 *   POST   /      add one (or reword the one still waiting)
 *   DELETE /:id   take one back, unless it was confirmed
 *
 * Managers answer under /api/v1/manager/claims.
 */

import { Router } from "express";
import { requireAuth } from "../../middleware/require-auth.js";
import { claimLimiter } from "../../middleware/rate-limit.js";
import { addClaimHandler, listClaimsHandler, withdrawClaimHandler } from "./controller.js";

export const goalClaimsRouter: Router = Router();

goalClaimsRouter.get("/", requireAuth(), listClaimsHandler);
goalClaimsRouter.post("/", requireAuth(), claimLimiter, addClaimHandler);
goalClaimsRouter.delete("/:id", requireAuth(), claimLimiter, withdrawClaimHandler);
