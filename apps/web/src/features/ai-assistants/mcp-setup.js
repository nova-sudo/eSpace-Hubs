/**
 * Pure helpers for the AI assistants tab: the MCP endpoint URL and the
 * copy-paste setup snippets per client. `TOKEN_PLACEHOLDER` stands in
 * until the user creates a token.
 */

export const MCP_PATH = "/api/v1/mcp";
export const SERVER_KEY = "espace-hubs";
export const TOKEN_PLACEHOLDER = "<your token>";

export function mcpUrl(origin) {
  return `${String(origin || "").replace(/\/+$/, "")}${MCP_PATH}`;
}

export function claudeCodeCommand(url, token = TOKEN_PLACEHOLDER) {
  return `claude mcp add --transport http ${SERVER_KEY} ${url} --header "Authorization: Bearer ${token}"`;
}

export function jsonConfig(url, token = TOKEN_PLACEHOLDER) {
  return JSON.stringify(
    {
      mcpServers: {
        [SERVER_KEY]: { url, headers: { Authorization: `Bearer ${token}` } },
      },
    },
    null,
    2,
  );
}

export const EXPIRY_OPTIONS = [
  { value: "30", label: "30 days", days: 30 },
  { value: "90", label: "90 days", days: 90 },
  { value: "365", label: "1 year", days: 365 },
  { value: "never", label: "Never", days: null },
];

export const ACCESS_OPTIONS = [
  { value: "read", label: "Read only" },
  { value: "read_write", label: "Read and write" },
];

export function accessLabel(scopes) {
  const has = (s) => Array.isArray(scopes) && scopes.includes(s);
  const base = has("goals:write") ? "Read and write" : "Read only";
  return has("team:read") ? `${base}, with team` : base;
}
