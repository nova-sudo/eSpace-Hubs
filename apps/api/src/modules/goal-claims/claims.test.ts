import assert from "node:assert/strict";
import test from "node:test";
import { checkClaim, claimUrl } from "./claims.js";

const RESTORE = { widget: "RESTORE_TIME", kind: "auto", source: { environments: [] } };
const DEFECTS = { widget: "DEFECT_RATE", kind: "auto", source: {} };
const why = (spec: Record<string, unknown> | null, input: object) => {
  try {
    checkClaim(spec, { goalId: "g", text: "Because", ...input } as never);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

test("a part is one the goal has, under the app's own name", () => {
  const c = checkClaim(RESTORE, { goalId: "g", kind: "part", subject: "on_call_cover", text: "  Nights in October. ", url: "https://wiki.test/rota" });
  assert.deepEqual(c, { kind: "part", subject: "on_call_cover", subjectLabel: "On-call cover", text: "Nights in October.", url: "https://wiki.test/rota" });
  assert.match(why(RESTORE, { kind: "part", subject: "hours_saved" })!, /On-call cover \(on_call_cover\)/);
});

test("a defect is known by its fix, however the address is written", () => {
  const at = (subject: string) => checkClaim(DEFECTS, { goalId: "g", kind: "defect", subject, text: "Not mine" }).subject;
  assert.equal(at("https://GitHub.com/Acme/API/pull/12/files?w=1"), at("https://github.com/acme/api/pull/12"));
  assert.match(why(DEFECTS, { kind: "defect" })!, /which pull request/);
  assert.match(why(RESTORE, { kind: "defect", subject: "x" })!, /counts defects/);
});

test("only a measured goal takes an explanation, and nothing is empty", () => {
  assert.equal(why(RESTORE, { kind: "explanation" }), null);
  assert.match(why({ widget: "COUNTER", kind: "manual" }, { kind: "explanation" })!, /note to its entries/);
  assert.match(why(RESTORE, { kind: "explanation", text: "  " })!, /Say what/);
  assert.match(why(null, { kind: "explanation" })!, /no tracker/);
});

test("a link must open in a browser", () => {
  assert.equal(claimUrl("  "), null);
  assert.equal(claimUrl("https://a.test/x"), "https://a.test/x");
  for (const bad of ["javascript:alert(1)", "not a link", "ftp://a.test"]) assert.throws(() => claimUrl(bad), /https/);
});
