/** The gate in front of every manager tool: scope, live capability, own reports only. */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import type { McpScope, User } from "../../db/types.js";
import { canReadTeam, canWriteTeam, resolveTeamReport } from "./team-access.js";
import { scopesForAccess, type McpPrincipal } from "./tokens.js";

const orgId = new ObjectId();
const me = new ObjectId();
const principal = (scopes: McpScope[], roles: string[] = ["manager"]): McpPrincipal => ({
  userId: me,
  orgId,
  user: { _id: me, orgId, status: "active", role: roles[0], roles } as unknown as User,
  tokenId: new ObjectId(),
  scopes,
});
const ALL = scopesForAccess(true, true);

test("scopes follow the two choices; team changes need both", () => {
  assert.deepEqual(scopesForAccess(false, false), ["goals:read"]);
  assert.deepEqual(scopesForAccess(true, false), ["goals:read", "goals:write"]);
  assert.deepEqual(scopesForAccess(false, true), ["goals:read", "team:read"]);
  assert.deepEqual(ALL, ["goals:read", "goals:write", "team:read", "team:write"]);
});

test("needs the scope and the live manager capability", () => {
  assert.equal(canReadTeam(principal(ALL)), true);
  assert.equal(canReadTeam(principal(["goals:read", "goals:write"])), false);
  assert.equal(canReadTeam(principal(ALL, ["dev"])), false);
  assert.equal(canReadTeam(principal(ALL, ["admin", "manager"])), true);
  assert.equal(canWriteTeam(principal(["goals:read", "goals:write", "team:read"])), false);
  assert.equal(canWriteTeam(principal(ALL)), true);
});

test("resolves only the caller's own active reports", async () => {
  const person = (over: Partial<User>) =>
    ({ _id: new ObjectId(), orgId, managerId: me, status: "active", ...over }) as unknown as User;
  const mine = person({});
  const cases = [person({ managerId: new ObjectId() }), person({ managerId: null }), person({ status: "disabled" }), person({ orgId: new ObjectId() })];
  const findUser = async (q: { _id: ObjectId }) => [mine, ...cases].find((u) => u._id.equals(q._id)) ?? null;
  const get = (p: McpPrincipal, id: string, write = false) => resolveTeamReport(p, id, { findUser, write });

  assert.equal(await get(principal(ALL), mine._id.toHexString()), mine);
  for (const c of cases) {
    await assert.rejects(get(principal(ALL), c._id.toHexString()), { status: 404 });
  }
  await assert.rejects(get(principal(ALL), "nope"), { status: 404 });
  await assert.rejects(get(principal(["goals:read"]), mine._id.toHexString()), { status: 403 });
  await assert.rejects(get(principal(["goals:read", "team:read"]), mine._id.toHexString(), true), { status: 403 });
});
