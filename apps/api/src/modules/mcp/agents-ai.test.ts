/**
 * The MCP agent tools run on Claude, whatever an older environment still
 * says. AI_PROVIDER / MISTRAL_API_KEY used to steer them to Mistral.
 */
import test from "node:test";
import assert from "node:assert/strict";

process.env.AI_PROVIDER = "mistral";
process.env.MISTRAL_API_KEY = "test-mistral-key";
process.env.ANTHROPIC_BACKEND = "litellm";
process.env.LITELLM_API_KEY = "test-litellm-key";
process.env.LITELLM_BASE_URL = "https://gateway.test";
delete process.env.ANTHROPIC_MODEL;
delete process.env.LITELLM_MODEL;

const urls: string[] = [];
let reply = "{}";
globalThis.fetch = (async (input: unknown) => {
  urls.push(input instanceof Request ? input.url : String(input));
  return new Response(
    JSON.stringify({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5",
      content: [{ type: "text", text: reply }],
      stop_reason: "end_turn",
      usage: { input_tokens: 1, output_tokens: 1 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { appMcpAgents } = await import("./agents-ai.js");

function assertOnlyClaude() {
  assert.deepEqual(urls.splice(0), ["https://gateway.test/v1/messages"]);
}

test("grade_pr calls Claude", async () => {
  reply = '{"pass": false, "reasoning": "No tests.", "violations": ["No tests"]}';
  const out = await appMcpAgents.gradePr({ id: 1, title: "t", body: "b", comments: [] }, ["Has tests"]);
  assertOnlyClaude();
  assert.equal(out.model, "claude-sonnet-5");
  assert.deepEqual(out.verdict, { pass: false, reasoning: "No tests.", violations: ["No tests"] });
});

test("grade_goal_tier calls Claude", async () => {
  reply = '{"tier": "achieved", "reasoning": "On target.", "confidence": "high"}';
  const out = await appMcpAgents.gradeTier({
    goalTitle: "PDP",
    tiers: { notAchieved: null, achieved: "All milestones", overAchieved: null, roleModel: null },
    currentData: "done",
  });
  assertOnlyClaude();
  assert.equal(out.verdict.tier, "achieved");
});

test("analyze_goals calls Claude", async () => {
  reply = "not json";
  const [out] = await appMcpAgents.classify([{ id: "g1", title: "PDP", kind: "L2" }]);
  assertOnlyClaude();
  assert.equal(out?.goalId, "g1");
  assert.ok(out && "error" in out && /Invalid JSON/.test(out.error));
});

test("a plan document is read into text, and a file it can't read says why", async () => {
  const doc = await appMcpAgents.readDocument({ bytes: Buffer.from("Month,Milestone\nJanuary,Finish the Rust course\n"), filename: "plan.csv" });
  assert.match(doc.text, /January.*Finish the Rust course/);
  await assert.rejects(appMcpAgents.readDocument({ bytes: Buffer.from("hello"), filename: "plan.exe" }), /PDF|supported|file/i);
  assert.equal(urls.length, 0);
});
