import test from "node:test";
import assert from "node:assert/strict";

import { ALL_SPEC_KINDS, SPEC_KIND_META, buildSpec, environmentName, environmentNames, mixesBranches, parseRunbookUrl } from "./index.js";

const check = (environments) =>
  buildSpec({
    goalId: "g1",
    title: "Restore dev environments",
    kind: "auto",
    widget: "RESTORE_TIME",
    source: {
      provider: "combined",
      metric: "restore_time",
      window: "quarter",
      target: { op: "<=", value: 120 },
      environments,
    },
  });
const errorsOf = (environments) => check(environments).errors?.join("; ") ?? "";

test("every tracker kind has a label and a variant", () => {
  for (const kind of ALL_SPEC_KINDS) assert.ok(SPEC_KIND_META[kind]?.label, `${kind} has no meta`);
});

test("environments survive a save, normalised to what their provider uses", () => {
  const out = check([
    { provider: "github_actions", repo: "Acme/App", branch: " dev ", workflow: "deploy-dev.yml", job: "ignored" },
    { provider: "gitlab", repo: "acme/api", environment: "Dev" },
    { provider: "jenkins", job: "Deploy-Dev", runbook: "https://github.com/acme/app/blob/main/docs/Runbook.md" },
  ]);
  assert.equal(out.ok, true, out.errors?.join("; "));
  assert.deepEqual(out.spec.source.environments, [
    { provider: "github_actions", repo: "acme/app", branch: "dev", workflow: "deploy-dev.yml" },
    { provider: "gitlab", repo: "acme/api", environment: "Dev" },
    { provider: "jenkins", job: "Deploy-Dev", runbook: "https://github.com/acme/app/blob/main/docs/Runbook.md" },
  ]);
});

test("a tracker with no environments yet is valid: that is the setup state", () => {
  const out = check(undefined);
  assert.equal(out.ok, true);
  assert.equal(out.spec.source.environments, undefined);
});

test("a half-filled environment is refused with what it needs, never dropped", () => {
  assert.match(errorsOf([{ provider: "github_actions", repo: "a/b" }]), /Environment 1: pick the deploy workflow/);
  assert.match(errorsOf([{ provider: "jenkins" }]), /pick a Jenkins job/);
  assert.match(errorsOf([{ provider: "gitlab", repo: "a/b" }]), /GitLab environment or a branch/);
  assert.match(errorsOf([{ provider: "circleci" }]), /provider must be/);
  assert.match(errorsOf([{ provider: "jenkins", job: "x", runbook: "docs/runbook.md" }]), /web address/);
  assert.match(errorsOf(Array.from({ length: 9 }, () => ({ provider: "jenkins", job: "x" }))), /at most 8/);
});

test("runbook addresses from both hosts are read, nested GitLab groups included", () => {
  assert.deepEqual(parseRunbookUrl("https://github.com/Acme/App/blob/main/docs/Dev%20env.md#restore"), {
    provider: "github",
    repo: "acme/app",
    ref: "main",
    path: "docs/Dev env.md",
  });
  assert.deepEqual(parseRunbookUrl("https://git.acme.io/team/web/app/-/blob/dev/RUNBOOK.md"), {
    provider: "gitlab",
    repo: "team/web/app",
    ref: "dev",
    path: "RUNBOOK.md",
  });
  assert.equal(parseRunbookUrl("https://github.com/acme/app"), null);
  assert.equal(parseRunbookUrl("javascript:alert(1)"), null);
});

test("environmentName", () => {
  assert.equal(environmentName({ provider: "github_actions", repo: "acme/app", branch: "dev", workflow: "d.yml" }), "app · dev");
  assert.equal(environmentName({ provider: "jenkins", job: "Deploy" }), "Deploy");
});

test("a GitHub environment needs its branch, or other branches' runs would end its outages", () => {
  assert.match(errorsOf([{ provider: "github_actions", repo: "a/b", workflow: "d.yml" }]), /name the branch/);
});

test("environments that would share a name are told apart", () => {
  const gh = (repo, workflow) => ({ provider: "github_actions", repo, branch: "dev", workflow });
  assert.deepEqual(environmentNames([gh("a/app", "x.yml"), gh("b/app", "x.yml"), gh("a/api", "x.yml")]), [
    "a/app · dev · x.yml",
    "b/app · dev · x.yml",
    "api · dev",
  ]);
  assert.deepEqual(environmentNames([gh("a/app", "x.yml"), gh("a/app", "x.yml")]), [
    "a/app · dev · x.yml",
    "a/app · dev · x.yml (2)",
  ]);
});

test("an older GitLab address without the dash is still GitLab", () => {
  assert.equal(parseRunbookUrl("https://git.acme.io/team/app/blob/dev/RUNBOOK.md").provider, "gitlab");
});

test("a GitHub environment is kept by name, and needs one", () => {
  const out = check([{ provider: "github", repo: "Acme/App", environment: "Staging", branch: "dev", workflow: "x.yml" }]);
  assert.equal(out.ok, true, out.errors?.join("; "));
  assert.deepEqual(out.spec.source.environments, [{ provider: "github", repo: "acme/app", environment: "Staging" }]);
  assert.equal(environmentName(out.spec.source.environments[0]), "app · Staging");
  assert.match(errorsOf([{ provider: "github", repo: "a/b" }]), /pick a GitHub environment/);
});

test("Vercel's Preview is known to mix branches; a named environment is not", () => {
  const gh = (environment) => ({ provider: "github", repo: "a/b", environment });
  assert.equal(mixesBranches(gh("Preview")), true);
  assert.equal(mixesBranches(gh("Preview – web-api")), true);
  assert.equal(mixesBranches(gh("Production")), false);
  assert.equal(mixesBranches({ provider: "gitlab", repo: "a/b", environment: "Preview" }), false);
});
