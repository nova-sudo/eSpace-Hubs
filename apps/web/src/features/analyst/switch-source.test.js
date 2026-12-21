import test from "node:test";
import assert from "node:assert/strict";

import { switchSource } from "./switch-source.js";

test("a widget switch keeps the choices that still apply and nothing else", () => {
  const jenkins = { provider: "jenkins", metric: "deploy_frequency", filter: { job: "Deploy" } };
  assert.deepEqual(switchSource({ provider: "github_actions", metric: "build_pass_rate" }, jenkins), {
    provider: "jenkins",
    metric: "build_pass_rate",
    filter: { job: "Deploy" },
  });
  const bugs = { provider: "gitlab", metric: "ticket_type_share", filter: { repo: "a/b", ticketType: "Bug" } };
  assert.deepEqual(switchSource({ provider: "combined", metric: "defect_rate" }, bugs), {
    provider: "gitlab",
    metric: "defect_rate",
    filter: { repo: "a/b" },
  });
  const restore = { provider: "combined", metric: "restore_time" };
  assert.equal(switchSource(restore, bugs), restore);
  assert.equal(switchSource({ provider: "combined", metric: "ticket_type_share" }, bugs), bugs);
});
