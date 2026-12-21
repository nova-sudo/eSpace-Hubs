import test from "node:test";
import assert from "node:assert/strict";

import { traceOrigin } from "./trace-origin.js";
import { jiraText } from "../api-clients/jira.js";
import { rootCauseFrom } from "../metrics/escaped-defects.js";

const fix = {
  id: "gh-9",
  source: "github",
  number: 9,
  web_url: "https://github.com/acme/app/pull/9",
  description: "",
};
const pull = (number) => ({ number, title: `PR ${number}`, mergedAt: "2026-10-01T00:00:00Z", url: "" });

test("reads history from the fix's base commit and names the PR behind it", async () => {
  const asked = [];
  const origin = await traceOrigin(fix, {
    changes: async () => ({ baseSha: "base", files: [{ path: "a.js" }, { path: "b.js" }] }),
    lastCommit: async (sha, path) => (asked.push([sha, path]), `c-${path}`),
    pulls: async () => [pull(4)],
  });
  assert.deepEqual(asked, [["base", "a.js"], ["base", "b.js"]]);
  assert.equal(origin.number, 4);
  assert.equal(origin.key, "github:acme/app#4");
});

test("a revert that names its PR needs no lookups", async () => {
  const origin = await traceOrigin({ ...fix, description: "Reverts acme/app#7" }, {});
  assert.equal(origin.key, "github:acme/app#7");
});

test("files pushed without a PR, or only new files, have no origin", async () => {
  const none = { changes: async () => ({ baseSha: "b", files: [{ path: "a.js" }] }), lastCommit: async () => "c", pulls: async () => [] };
  assert.equal(await traceOrigin(fix, none), null);
  assert.equal(await traceOrigin(fix, { changes: async () => ({ baseSha: "b", files: [{ path: "n.js", added: true }] }) }), null);
});

test("a rate limit is thrown, never read as 'no origin'; a missing PR is final", async () => {
  const failing = (err) => ({ changes: async () => { throw Object.assign(new Error("x"), err); } });
  await assert.rejects(traceOrigin(fix, failing({ status: 403, rateLimited: true })));
  await assert.rejects(traceOrigin(fix, failing({ status: 502 })));
  assert.equal(await traceOrigin(fix, failing({ status: 404 })), null);
});

test("a root cause is read from both Jira description formats", () => {
  const doc = {
    type: "doc",
    content: [
      { type: "heading", content: [{ type: "text", text: "Root cause" }] },
      { type: "paragraph", content: [{ type: "text", text: "Stale cache key." }] },
    ],
  };
  assert.equal(rootCauseFrom(jiraText(doc)), "Stale cache key.");
  assert.equal(rootCauseFrom(jiraText("h2. Root cause\nStale cache key.")), "Stale cache key.");
  assert.equal(jiraText(null), "");
});

test("a commit carried on by a release PR belongs to the PR that wrote it", async () => {
  const origin = await traceOrigin(fix, {
    changes: async () => ({ baseSha: "b", files: [{ path: "a.js" }] }),
    lastCommit: async () => "c",
    pulls: async () => [{ ...pull(20), mergedAt: "2026-10-09T00:00:00Z" }, pull(10)],
  });
  assert.equal(origin.number, 10);
});
