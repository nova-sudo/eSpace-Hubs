/**
 * In-chat cards (MCP Apps, spec 2026-01-26). A tool gets a card by adding
 * `_meta: cardMeta("name")` to its registration; the card itself is
 * cards/views/name.tsx. Chat apps without card support ignore the metadata
 * and use the tool's JSON text as before, so the text is the fallback.
 * How to write one: apps/api/cards/README.md.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { appOrigin } from "../../lib/app-url.js";
import { CARD_HTML } from "./cards.generated.js";

export type CardName = keyof typeof CARD_HTML;

const CARD_MIME = "text/html;profile=mcp-app";

const cardUri = (name: CardName) => `ui://espace-hubs/${name}.html`;

/** `_meta` that shows a tool's result as a card. */
export function cardMeta(name: CardName): Record<string, unknown> {
  const uri = cardUri(name);
  // The flat key is the pre-1.0 spelling some chat apps still read.
  return { ui: { resourceUri: uri }, "ui/resourceUri": uri };
}

/** `_meta` for a tool only cards call: supporting chat apps hide it from the assistant. */
export function cardOnlyMeta(): Record<string, unknown> {
  return { ui: { visibility: ["app"] } };
}

/** `_meta` on every result, for the card only: what it may do, and how fresh it is. */
export function resultMeta(can: { write: boolean; writeTeam: boolean }, now: Date): Record<string, unknown> {
  return { "espace-hubs/card": { canWrite: can.write, canWriteTeam: can.writeTeam, appUrl: appOrigin(), at: now.getTime() } };
}

export function registerCards(server: McpServer): void {
  // The host's own font files; everything else is inside the page.
  const ui = { prefersBorder: false, csp: { resourceDomains: ["https://assets.claude.ai"] } };
  for (const name of Object.keys(CARD_HTML) as CardName[]) {
    const uri = cardUri(name);
    server.registerResource(`${name} card`, uri, { mimeType: CARD_MIME, _meta: { ui } }, () => ({
      contents: [{ uri, mimeType: CARD_MIME, text: CARD_HTML[name], _meta: { ui } }],
    }));
  }
}
