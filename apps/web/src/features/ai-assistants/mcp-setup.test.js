import assert from "node:assert/strict";
import test from "node:test";
import { TOKEN_PLACEHOLDER, claudeCodeCommand, jsonConfig, mcpUrl } from "./mcp-setup.js";

test("builds the MCP endpoint from the site origin", () => {
  assert.equal(mcpUrl("https://hubs.example.com/"), "https://hubs.example.com/api/v1/mcp");
});

test("puts the token in the Claude Code command", () => {
  assert.equal(
    claudeCodeCommand("https://h/api/v1/mcp", "esh_mcp_x"),
    'claude mcp add --transport http espace-hubs https://h/api/v1/mcp --header "Authorization: Bearer esh_mcp_x"',
  );
});

test("uses a placeholder until a token exists", () => {
  const cfg = JSON.parse(jsonConfig("https://h/api/v1/mcp"));
  assert.equal(cfg.mcpServers["espace-hubs"].headers.Authorization, `Bearer ${TOKEN_PLACEHOLDER}`);
});
