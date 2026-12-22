/**
 * `npm run cards:preview -w apps/api`, then open http://localhost:4100.
 * Shows every card with the sample results in cards/fixtures/<card>.json
 * inside a stand-in chat app, in light, dark and phone width. Cards are
 * rebuilt on reload. Development only: nothing here ships.
 *
 * A fixture is a list of cases: { title, input?, result | error, calls? }.
 * `calls` answers the tools the card's buttons use: a result object, or
 * { "error": "message" }. Tools that aren't listed get the case's result.
 */

import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCards } from "./build.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 4100;

/** The chat app's side, run in the preview page. */
function host(cases) {
  const theme = new URLSearchParams(location.search).get("theme") || "light";
  const wrap = (value, error) =>
    error
      ? { isError: true, content: [{ type: "text", text: error }] }
      : {
          content: [{ type: "text", text: JSON.stringify(value) }],
          _meta: { "espace-hubs/card": { canWrite: true, canWriteTeam: true, appUrl: location.origin, at: Date.now() } },
        };
  const frames = new Map();
  for (const el of document.querySelectorAll("iframe")) {
    frames.set(el, cases[el.dataset.card][Number(el.dataset.case)]);
  }
  addEventListener("message", async (e) => {
    const el = [...frames.keys()].find((f) => f.contentWindow === e.source);
    const m = e.data;
    if (!el || !m?.method) return;
    const c = frames.get(el);
    const send = (msg) => e.source.postMessage({ jsonrpc: "2.0", ...msg }, "*");
    const reply = (result) => send({ id: m.id, result });
    if (m.method !== "ui/notifications/size-changed") console.log(el.dataset.card, m.method, JSON.stringify(m.params));
    switch (m.method) {
      case "ui/initialize":
        return reply({
          protocolVersion: "2026-01-26",
          hostInfo: { name: "preview", version: "1" },
          hostCapabilities: { serverTools: {}, openLinks: {}, message: { text: {} }, updateModelContext: { text: {} } },
          hostContext: { theme, locale: "en-GB" },
        });
      case "ui/notifications/initialized":
        send({ method: "ui/notifications/tool-input", params: { arguments: c.input ?? {} } });
        return send({ method: "ui/notifications/tool-result", params: wrap(c.result, c.error) });
      case "ui/notifications/size-changed":
        el.style.height = `${m.params.height}px`;
        return;
      case "tools/call": {
        await new Promise((r) => setTimeout(r, 400));
        const answer = c.calls?.[m.params.name] ?? c.result;
        return reply(wrap(answer, answer?.error));
      }
      default:
        if (m.id !== undefined) reply({});
    }
  });
}

function page(cards, only, theme) {
  const names = Object.keys(cards).filter((n) => !only || n === only);
  const cases = Object.fromEntries(
    names.map((n) => {
      const file = join(root, "fixtures", `${n}.json`);
      return [n, existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []];
    }),
  );
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const frame = (n, i, w) =>
    `<iframe sandbox="allow-scripts" data-card="${n}" data-case="${i}" style="width:${w}px" srcdoc="${esc(cards[n])}"></iframe>`;
  const body = names
    .map((n) =>
      cases[n].length === 0
        ? `<h2>${n}</h2><p>No fixture: add cards/fixtures/${n}.json</p>`
        : cases[n].map((c, i) => `<h2>${n}: ${esc(c.title)}</h2><div>${frame(n, i, 640)}${frame(n, i, 340)}</div>`).join(""),
    )
    .join("");
  const dark = theme === "dark";
  // Listener first: a card may say hello before the page has finished loading.
  return `<!DOCTYPE html><meta charset="utf-8"><title>Cards</title>
<style>:root{color-scheme:${dark ? "dark" : "light"}}body{font:14px system-ui;margin:24px;background:${dark ? "#262624" : "#faf9f5"};color:${dark ? "#fff" : "#111"}}
iframe{border:0;height:80px}h2+div{display:flex;flex-wrap:wrap;align-items:flex-start;gap:24px}h2{font-size:13px;margin:28px 0 8px}</style>
<a href="?theme=${dark ? "light" : "dark"}">${dark ? "Light" : "Dark"}</a>
<div id="all"></div><template id="t">${body}</template>
<script>document.getElementById("all").append(document.getElementById("t").content);(${host})(${JSON.stringify(cases).replace(/</g, "\\u003c")})</script>`;
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    try {
      const html = page(await buildCards(), url.pathname.slice(1) || null, url.searchParams.get("theme"));
      res.writeHead(200, { "content-type": "text/html" }).end(html);
    } catch (err) {
      res.writeHead(500, { "content-type": "text/plain" }).end(String(err));
    }
  })
  .listen(port, () => console.log(`Cards preview: http://localhost:${port} (one card: /<name>, dark: ?theme=dark)`));
