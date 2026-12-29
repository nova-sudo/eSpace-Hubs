/**
 * What the agent keeps for a person between visits: how they like things
 * shown (`memory`), the views they pinned (`views`) and whether Home may open
 * with what changed. One row per person. A pinned view keeps what was asked
 * for, never the numbers.
 */

import { randomUUID } from "node:crypto";
import type { ObjectId } from "mongodb";
import { getAgentProfilesCollection } from "../../db/collections.js";
import type { AgentMemory, PinnedView } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";

export const MAX_MEMORY = 20;
export const MAX_VIEWS = 12;
type Who = { orgId: ObjectId; userId: ObjectId };

const keyOf = ({ orgId, userId }: Who) => ({ orgId, userId });

export interface ProfileView { memory: AgentMemory[]; views: PinnedView[]; opening: boolean }

export async function readProfile(who: Who): Promise<ProfileView> {
  const row = await getAgentProfilesCollection().then((c) => c.findOne(keyOf(who)));
  return { memory: row?.memory ?? [], views: row?.views ?? [], opening: row?.opening !== false };
}

/** Add to a list that may not grow past `max`; false when it is full. */
async function push(who: Who, field: "memory" | "views", item: AgentMemory | PinnedView, max: number): Promise<boolean> {
  const c = await getAgentProfilesCollection();
  await c.updateOne(keyOf(who), { $setOnInsert: { ...keyOf(who), updatedAt: new Date() } }, { upsert: true });
  const res = await c.updateOne({ ...keyOf(who), [`${field}.${max - 1}`]: { $exists: false } }, { $push: { [field]: item } as never, $set: { updatedAt: new Date() } });
  return res.matchedCount === 1;
}

const pull = async (who: Who, field: "memory" | "views", id: string): Promise<void> => {
  const c = await getAgentProfilesCollection();
  await c.updateOne(keyOf(who), { $pull: { [field]: { id } } as never, $set: { updatedAt: new Date() } });
};

export interface MemoryStore {
  list(): Promise<AgentMemory[]>;
  /** The kept line, or why it wasn't kept. */
  add(text: string): Promise<AgentMemory | string>;
  remove(id: string): Promise<void>;
}

export const mongoMemory = (who: Who): MemoryStore => ({
  list: async () => (await readProfile(who)).memory,
  add: async (text) => {
    const item = { id: randomUUID().slice(0, 8), text, at: new Date() };
    return (await push(who, "memory", item, MAX_MEMORY)) ? item : `${MAX_MEMORY} things are remembered already. Forget one first.`;
  },
  remove: (id) => pull(who, "memory", id),
});

export async function forgetAll(who: Who): Promise<void> {
  const c = await getAgentProfilesCollection();
  await c.updateOne(keyOf(who), { $set: { memory: [], updatedAt: new Date() } });
}

export async function pinView(who: Who, view: Omit<PinnedView, "id" | "createdAt">): Promise<PinnedView> {
  const item: PinnedView = { ...view, id: randomUUID(), createdAt: new Date() };
  if (!(await push(who, "views", item, MAX_VIEWS))) throw new HttpError(409, "too_many_views", `You have ${MAX_VIEWS} pinned views. Remove one first.`);
  return item;
}

export const unpinView = (who: Who, id: string) => pull(who, "views", id);

export async function setOpening(who: Who, opening: boolean): Promise<void> {
  const c = await getAgentProfilesCollection();
  await c.updateOne(keyOf(who), { $set: { opening, updatedAt: new Date() }, $setOnInsert: keyOf(who) }, { upsert: true });
}
