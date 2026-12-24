/**
 * Which page the person has open when they talk to the agent, read from the
 * address: `{ page, goalId? }`. The agent uses it to know what "this" means.
 */

const SAFE_ID = /^[\w:.-]{1,200}$/;
const SAFE_PAGE = /^[a-z0-9-]{1,40}$/;

export function pageContext(pathname, search = "") {
  const [, , page = "home", third] = String(pathname || "").split("/");
  if (!SAFE_PAGE.test(page)) return {};
  let goalId = new URLSearchParams(search).get("goal");
  if (page === "goals" && third) {
    try {
      goalId = decodeURIComponent(third);
    } catch {
      goalId = null;
    }
  }
  return goalId && SAFE_ID.test(goalId) ? { page: "goal", goalId } : { page };
}
