import test from "node:test";
import assert from "node:assert/strict";
import { goalStatus } from "@espace-devhub/shared/goal-specs";
import { missingConnection, objectiveBadge, splitNotConnected, withConnection } from "./connection.js";

const auto = (widget, source) => ({ widget, kind: "auto", source });
const on = (...ids) => new Set(ids);

test("a combined source is fine with either code host", () => {
  const spec = auto("MERGED_COUNT", { provider: "combined" });
  assert.equal(missingConnection(spec, on()).label, "GitHub or GitLab");
  assert.equal(missingConnection(spec, on("gitlab")), null);
});

test("GitHub Actions is GitHub, and a ticket type needs Jira as well", () => {
  assert.deepEqual(missingConnection(auto("BUILD_PASS_RATE", { provider: "github_actions" }), on("jira")).providers, ["github"]);
  const type = auto("TICKET_TYPE_SHARE", { provider: "github" });
  assert.equal(missingConnection(type, on()).label, "GitHub and Jira");
  assert.equal(missingConnection(type, on("github")).label, "Jira");
  assert.equal(missingConnection(auto("CODE_RUBRIC", null), on("gitlab")).label, "GitHub");
});

test("nothing is claimed for a manual goal, or before the list has loaded", () => {
  assert.equal(missingConnection({ widget: "COUNTER", kind: "manual" }, on()), null);
  assert.equal(missingConnection(auto("LINKAGE", { provider: "github" }), null), null);
  assert.equal(missingConnection(null, on()), null);
});

test("a scorecard with parts of its own is only partly cut off", () => {
  const scorecard = { components: [
    { label: "First-pass rate", widget: "FIRST_PASS_RATE", kind: "auto", source: { provider: "combined" } },
    { label: "Bugs fixed", widget: "COUNTER", kind: "manual" },
  ] };
  const spec = { widget: "SCORECARD", kind: "hybrid", scorecard };
  const m = missingConnection(spec, on());
  assert.equal(m.partial, true);
  assert.equal(m.part, "First-pass rate");
  assert.equal(missingConnection({ ...spec, scorecard: { components: scorecard.components.slice(0, 1) } }, on()).partial, false);
});

test("only an auto-tracked goal turns into Not connected, and its key stays", () => {
  const missing = missingConnection(auto("LINKAGE", { provider: "github" }), on());
  const s = withConnection(goalStatus({ hasTracker: true, auto: true }), missing);
  assert.equal(s.label, "Not connected");
  assert.equal(s.status, "auto");
  assert.match(s.description, /Connect GitHub in Settings/);
  assert.equal(withConnection(goalStatus({ hasTracker: true, auto: true, tier: "role_model" }), missing).label, "Exceeding");
  assert.equal(withConnection(goalStatus({ hasTracker: true, auto: true }), null).label, "Auto-tracked");
});

test("counts and objectives keep not-connected and off-target goals visible", () => {
  const missing = missingConnection(auto("LINKAGE", { provider: "github" }), on());
  const plain = goalStatus({ hasTracker: true, auto: true });
  const off = withConnection(plain, missing);
  const counts = [{ status: "auto", label: "Auto-tracked", count: 3 }];
  assert.deepEqual(splitNotConnected(counts, [plain, off, off]).map((c) => `${c.count} ${c.label}`), ["1 Auto-tracked", "2 Not connected"]);
  assert.equal(splitNotConnected(counts, [plain]), counts);
  assert.equal(objectiveBadge([off, off]).label, "Not connected");
  assert.equal(objectiveBadge([off, plain]).label, "Auto-tracked");
  assert.equal(objectiveBadge([]), null);
  const logged = { ...goalStatus({ hasTracker: true, hasData: true }), target: { tone: "peach" } };
  assert.equal(objectiveBadge([logged]).offTarget, 1);
});
