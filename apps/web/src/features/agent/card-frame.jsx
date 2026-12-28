"use client";

/**
 * One of our in-chat cards inside the page. The card runs in a sandbox with
 * no origin of its own, so it can't read the session or the page: all it can
 * do is ask through card-host.js.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { announceAgentChange } from "@/lib/agent-changes";
import { apiGet, apiPost } from "@/lib/api-client";
import { answerCard, hostContext, linkTarget } from "./card-host";
import { noteFromCard } from "./agent-store";

const htmlByName = new Map();

function loadCard(name) {
  if (!htmlByName.has(name)) {
    const load = apiGet(`/agent/cards/${encodeURIComponent(name)}`).then((r) => {
      if (r.ok) return r.data.html;
      htmlByName.delete(name);
      return null;
    });
    htmlByName.set(name, load);
  }
  return htmlByName.get(name);
}

/** The composer behind some tools can think for minutes; the default 20s is for pages. */
const TOOL_TIMEOUT_MS = 5 * 60 * 1000;

/** Call a tool because the person pressed something. */
export async function callTool(name, args) {
  const r = await apiPost("/agent/tools/call", { name, arguments: args }, { signal: AbortSignal.timeout(TOOL_TIMEOUT_MS) });
  // A card doesn't say whether its button read or saved, so both reload the page's data.
  announceAgentChange();
  return r.ok ? r.data : { isError: true, content: [{ type: "text", text: r.error.message }] };
}

/** `onCalled(name, ok)`: the person's press in the card ran a tool. */
export function CardFrame({ id, content, onSay, onCalled }) {
  const name = /([a-z-]+)\.html$/.exec(content.resourceUri ?? "")?.[1] ?? "";
  const router = useRouter();
  const frame = useRef(null);
  const [html, setHtml] = useState(undefined);
  const [height, setHeight] = useState(120);
  const latest = useRef(null);
  latest.current = { content, onSay, onCalled, router };

  useEffect(() => {
    let live = true;
    void loadCard(name).then((h) => live && setHtml(h));
    return () => {
      live = false;
    };
  }, [name]);

  useEffect(() => {
    if (!html) return undefined;
    const post = (message) => frame.current?.contentWindow?.postMessage({ jsonrpc: "2.0", ...message }, "*");
    const onMessage = (event) => {
      if (event.source !== frame.current?.contentWindow || event.data?.jsonrpc !== "2.0" || !event.data.method) return;
      void answerCard(event.data, {
        post,
        content: latest.current.content,
        context: hostContext,
        callTool: async (tool, args) => {
          const result = await callTool(tool, args);
          latest.current.onCalled?.(tool, !result.isError);
          return result;
        },
        say: (text) => latest.current.onSay(text),
        note: (text) => noteFromCard(id, text),
        openLink: (url) => {
          const to = linkTarget(url, window.location.origin);
          if (to?.path) latest.current.router.push(to.path);
          else if (to?.href) window.open(to.href, "_blank", "noopener,noreferrer");
        },
        resize: setHeight,
      });
    };
    window.addEventListener("message", onMessage);
    const theme = new MutationObserver(() => post({ method: "ui/notifications/host-context-changed", params: hostContext() }));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      window.removeEventListener("message", onMessage);
      theme.disconnect();
    };
  }, [html, id]);

  if (html === null) {
    return <p className="text-[13px] text-muted-fg">This card couldn&apos;t be loaded. Ask again to see it.</p>;
  }
  return html ? (
    <iframe
      ref={frame}
      title={content.title ?? "Card"}
      sandbox="allow-scripts"
      srcDoc={html}
      className="block w-full border-0 bg-transparent"
      style={{ height, colorScheme: "auto" }}
    />
  ) : (
    <div aria-hidden="true" className="h-[120px] rounded-[var(--radius-xl)] bg-card motion-safe:animate-pulse" />
  );
}
