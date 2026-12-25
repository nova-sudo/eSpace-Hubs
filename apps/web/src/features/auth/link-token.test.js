import test from "node:test";
import assert from "node:assert/strict";

import { isDeadLink, looksComplete } from "./link-token.js";

test("a cut or altered link is caught before the form", () => {
  assert.equal(looksComplete("a".repeat(43)), true);
  assert.equal(looksComplete("abc"), false);
  assert.equal(looksComplete(""), false);
  assert.equal(looksComplete(null), false);
  assert.equal(looksComplete(`${"a".repeat(42)}=`), false);
});

test("a used or old token is a dead link; a weak password is not", () => {
  assert.equal(isDeadLink({ code: "invalid_token" }), true);
  assert.equal(isDeadLink({ code: "validation_error", details: [{ path: "token" }] }), true);
  assert.equal(isDeadLink({ code: "validation_error", details: [{ path: ["body", "token"] }] }), true);
  assert.equal(isDeadLink({ code: "validation_error", details: [{ path: "password" }] }), false);
  assert.equal(isDeadLink({ code: "network_error" }), false);
  assert.equal(isDeadLink(null), false);
});
