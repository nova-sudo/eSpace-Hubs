import { proxyFetch } from "./proxy-fetch";

/** A Jira rich-text document (or wiki string) as plain lines. */
export function jiraText(node) {
  if (typeof node === "string") return node.replace(/^h[1-6]\.\s*/gm, "# ");
  if (!node || typeof node !== "object") return "";
  if (node.type === "text") return node.text || "";
  if (node.type === "hardBreak") return "\n";
  const inner = (Array.isArray(node.content) ? node.content : []).map(jiraText).join("");
  if (node.type === "heading") return `# ${inner}\n`;
  return node.type === "paragraph" ? `${inner}\n` : inner;
}

/**
 * Jira REST v3 client, narrow to what the dashboard actually needs.
 * Each method maps 1:1 to an endpoint — keep these dumb.
 */
/**
 * Issues by key. Jira may refuse the whole search over one key that doesn't
 * exist, and these keys come from free text ("GPT-4"), so a refused batch is
 * halved until the bad key stands alone and is left out.
 */
export async function issuesForKeys(keys, fields, fetcher = proxyFetch) {
  try {
    const res = await fetcher("jira", "search/jql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql: `key in (${keys.join(",")})`,
        fields,
        maxResults: Math.min(100, keys.length),
      }),
    });
    return Array.isArray(res?.issues) ? res.issues : [];
  } catch (err) {
    if (err?.status !== 400) throw err;
    if (keys.length === 1) return [];
    const mid = Math.ceil(keys.length / 2);
    const left = await issuesForKeys(keys.slice(0, mid), fields, fetcher);
    return [...left, ...(await issuesForKeys(keys.slice(mid), fields, fetcher))];
  }
}

export const jiraApi = {
  myself: () => proxyFetch("jira", "myself"),

  /**
   * Uses the new POST /search/jql endpoint (Atlassian deprecated /search in 2025).
   * We explicitly project the fields the UI renders to keep payloads small.
   */
  myIssues: (
    // Include recently-shipped tickets so the "Shipped" column isn't always
    // empty. Window done tickets to the last 90d so it doesn't grow forever.
    jql = 'assignee = currentUser() AND (resolution = Unresolved OR resolutiondate >= -90d) ORDER BY updated DESC',
  ) =>
    proxyFetch("jira", "search/jql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql,
        fields: [
          "summary",
          "status",
          "priority",
          "issuetype",
          "assignee",
          "updated",
          "duedate",
          "resolutiondate",
        ],
        maxResults: 50,
      }),
    }),

  /**
   * Issue type per key, for keys found in PR titles / branches. One JQL
   * `key in (...)` search per batch instead of one GET per issue — 50 keys
   * is one request. Keys the user can't see (other project, no permission)
   * simply don't come back; the caller treats them as unresolved, never as
   * "not a bug". Returns `{ KEY: "bug" }`, types lower-cased.
   */
  issueTypesForKeys: async (keys) => {
    const clean = (Array.isArray(keys) ? keys : []).filter(
      (k) => typeof k === "string" && /^[A-Z][A-Z0-9]+-\d+$/.test(k),
    );
    if (clean.length === 0) return {};
    const issues = await issuesForKeys(clean, ["issuetype"]);
    const out = {};
    for (const issue of issues) {
      const name = issue?.fields?.issuetype?.name;
      if (issue?.key && typeof name === "string") out[issue.key] = name.trim().toLowerCase();
    }
    return out;
  },

  /**
   * Ticket descriptions as text, headings kept as "# " lines. Cloud returns a
   * document tree, Server returns a wiki string; both come back as a string.
   */
  descriptionsForKeys: async (keys) => {
    const clean = (Array.isArray(keys) ? keys : []).filter(
      (k) => typeof k === "string" && /^[A-Z][A-Z0-9]+-\d+$/.test(k),
    );
    if (clean.length === 0) return {};
    const issues = await issuesForKeys(clean, ["description"]);
    const out = {};
    for (const issue of issues) {
      if (issue?.key) out[issue.key] = jiraText(issue?.fields?.description);
    }
    return out;
  },
};
