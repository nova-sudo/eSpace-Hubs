/** Where the plan lives: the user's `guided_progress` row, shared with the chat. */

import { getGuidedProgressCollection } from "../../db/collections.js";
import type { DataOwner } from "../mcp/data.js";
import type { PlanStore } from "./service.js";

const scopeOf = (who: DataOwner) => ({ orgId: who.orgId, userId: who.userId });

export const mongoPlanStore: PlanStore = {
  async replace(who, plan, expected) {
    const col = await getGuidedProgressCollection();
    const $set = { plan, updatedAt: new Date() };
    // Matching the whole plan makes "is it unchanged" and the write one step.
    if (expected) {
      return (await col.updateOne({ ...scopeOf(who), plan: { $eq: expected } }, { $set })).matchedCount > 0;
    }
    try {
      await col.updateOne({ ...scopeOf(who), plan: { $exists: false } }, { $set, $setOnInsert: scopeOf(who) }, { upsert: true });
      return true;
    } catch (err) {
      // The row exists with a plan after all: someone saved a first one meanwhile.
      if ((err as { code?: number })?.code === 11000) return false;
      throw err;
    }
  },

  async tick(who, actionId, doneAt) {
    const row = await getGuidedProgressCollection().then((c) =>
      c.findOneAndUpdate(
        { ...scopeOf(who), "plan.goals.actions.id": actionId },
        { $set: { "plan.goals.$[].actions.$[a].doneAt": doneAt, updatedAt: new Date() } },
        { arrayFilters: [{ "a.id": actionId }], returnDocument: "after" },
      ),
    );
    return row?.plan ?? null;
  },
};
