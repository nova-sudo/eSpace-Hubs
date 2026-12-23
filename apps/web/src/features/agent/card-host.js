/**
 * The website's side of the MCP Apps protocol (spec 2026-01-26): what a chat
 * app does for our in-chat cards, so the same cards work here unchanged. The
 * card's side is apps/api/cards/lib/host.ts.
 */

const PROTOCOL = "2026-01-26";

/** The cards' colour variables, filled from the site's own tokens. */
const TOKENS = {
  "--color-background-primary": "--card",
  "--color-background-secondary": "--card-alt",
  "--color-text-primary": "--fg",
  "--color-text-secondary": "--muted-fg",
  "--color-border-tertiary": "--line",
  "--color-background-inverse": "--ink",
  "--color-text-inverse": "--ink-on",
};

const FONT = "@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=swap');";

export function hostContext(root = document.documentElement) {
  const style = getComputedStyle(root);
  return {
    theme: root.dataset.theme === "dark" ? "dark" : "light",
    locale: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    styles: {
      variables: Object.fromEntries(Object.entries(TOKENS).map(([to, from]) => [to, style.getPropertyValue(from).trim()])),
      css: { fonts: FONT },
    },
  };
}

const textOf = (params) => (params?.content ?? []).map((c) => c.text ?? "").join("\n").trim();

/**
 * Answer one message from a card. `post` sends to the card; the handlers do
 * the work: callTool(name, args), say(text), note(text), openLink(url),
 * resize(height).
 */
export async function answerCard(message, { post, content, context, callTool, say, note, openLink, resize }) {
  const { id, method, params } = message;
  const reply = (result) => post({ id, result });
  switch (method) {
    case "ui/initialize":
      return reply({
        protocolVersion: PROTOCOL,
        hostInfo: { name: "eSpace Hubs", version: "1.0.0" },
        hostCapabilities: { serverTools: {}, openLinks: {}, message: { text: {} }, updateModelContext: { text: {} } },
        hostContext: context(),
      });
    case "ui/notifications/initialized":
      post({ method: "ui/notifications/tool-input", params: { arguments: content.toolInput ?? {} } });
      return post({ method: "ui/notifications/tool-result", params: content.result });
    case "ui/notifications/size-changed":
      if (Number.isFinite(params?.height)) resize(params.height);
      return undefined;
    case "tools/call":
      return reply(await callTool(params?.name, params?.arguments ?? {}));
    case "ui/message":
      return reply(say(textOf(params)) ? {} : { isError: true });
    case "ui/update-model-context":
      note(textOf(params));
      return reply({});
    case "ui/open-link":
      openLink(params?.url);
      return reply({});
    case "ping":
      return reply({});
    default:
      if (id !== undefined) post({ id, error: { code: -32601, message: "Method not found" } });
      return undefined;
  }
}

/** Where a card's link leads: a path inside the site, another https page, or nowhere. */
export function linkTarget(url, origin) {
  let parsed;
  try {
    parsed = new URL(url, origin);
  } catch {
    return null;
  }
  if (parsed.origin === origin) return { path: parsed.pathname + parsed.search + parsed.hash };
  return parsed.protocol === "https:" ? { href: parsed.href } : null;
}
