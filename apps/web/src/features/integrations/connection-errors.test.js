import test from "node:test";
import assert from "node:assert/strict";

import { connectionErrorField, describeConnectionError, describeLastError } from "./connection-errors.js";

const gitlab = { provider: "gitlab", label: "GitLab", url: "https://gitlab.example.com" };

test("a stored error reads as a sentence, not as a status line", () => {
  assert.equal(describeLastError("gitlab 401", gitlab), describeConnectionError({ status: 401 }, gitlab));
  assert.match(describeLastError("gitlab 401: {\"message\":\"nope\"}", gitlab), /^GitLab didn't accept/);
  assert.match(describeLastError("Timeout after 30s", gitlab), /took too long/);
  assert.match(describeLastError("Network: ECONNREFUSED 10.0.0.1:443", gitlab), /^Couldn't reach GitLab at gitlab\.example\.com/);
  assert.doesNotMatch(describeLastError("Network: ECONNREFUSED 10.0.0.1:443", gitlab), /ECONN/);
});

test("Jira is told about its password, not about scopes", () => {
  assert.doesNotMatch(describeConnectionError({ status: 401 }, { provider: "jira", label: "Jira" }), /permission|scope/);
});

test("set-up problems never show a variable name", () => {
  const raw = new Error("GitHub OAuth not configured for this engagement (no NEXT_PUBLIC_GITHUB_CLIENT_ID fallback).");
  assert.equal(
    describeConnectionError(raw, { provider: "github", label: "GitHub" }),
    "GitHub sign-in isn't set up for your organisation yet. Ask your admin to set it up.",
  );
});

test("an address problem belongs to the address field, anything else to the credential", () => {
  assert.equal(connectionErrorField({ code: "integration_unreachable" }), "url");
  assert.equal(connectionErrorField({ status: 404 }), "url");
  assert.equal(connectionErrorField({ status: 401 }), "secret");
  assert.equal(connectionErrorField(new Error("x")), "secret");
});
