import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = new EventTarget();
const load = () => import("./agent-changes.js");
const settle = () => new Promise((r) => setTimeout(r, 350));

test("several changes in a row reload once, and a removed listener stays quiet", async () => {
  const { announceAgentChange, onAgentChange } = await load();
  let reloads = 0;
  const off = onAgentChange(() => (reloads += 1));
  announceAgentChange();
  announceAgentChange();
  await settle();
  assert.equal(reloads, 1);
  off();
  announceAgentChange();
  await settle();
  assert.equal(reloads, 1);
});

test("only the app's own data is loaded again", async () => {
  const { isAgentData } = await load();
  for (const key of ["/completion-plan", "/assigned-goals?scope=viewing", ["evidence-files", "a,b"], ["my-manager-notes", "u"], "/manager/reports/u/notes", "/goal-claims"]) assert.ok(isAgentData(key), String(key));
  for (const key of [["gitlab", "merged"], "/integrations/jira/search", null, undefined, ["github-prs"]]) assert.ok(!isAgentData(key), String(key));
});

test("the goals reload keeps an edit that isn't saved yet", async () => {
  const { announceAgentChange } = await load();
  const saved = new Map();
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
  const tree = (title) => ({ l1s: [{ id: "o", title, l2s: [] }], assigned: [], updatedAt: "t" });
  let server = tree("First");
  globalThis.fetch = async () => new Response(JSON.stringify(server), { status: 200, headers: { "content-type": "application/json" } });
  const goals = await import("../features/goals/goals-store.js");
  await goals.fetchGoals();
  server = tree("From the agent");
  announceAgentChange();
  await settle();
  assert.equal(goals.getGoalsState().l1s[0].title, "From the agent");

  goals.updateL1("o", { title: "Typing" });
  await goals.reloadGoals();
  assert.equal(goals.getGoalsState().l1s[0].title, "Typing");
  goals.resetGoals();
});
