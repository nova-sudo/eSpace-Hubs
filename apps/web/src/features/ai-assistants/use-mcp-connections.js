"use client";

/**
 * Data layer for apps connected through MCP sign-in (Settings → AI
 * assistants): Claude.ai, ChatGPT and other assistants the user approved
 * on the consent page.
 *
 *   GET    /api/v1/mcp-tokens/connections       — active connections
 *   DELETE /api/v1/mcp-tokens/connections/:id   — disconnect
 */

import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet } from "@/lib/api-client";

export function useMcpConnections() {
  const [connections, setConnections] = useState(null); // null = loading
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    setError(null);
    const r = await apiGet("/mcp-tokens/connections");
    if (!r.ok) {
      setError(r.error?.message || "Couldn't load your connected apps.");
      setConnections([]);
      return;
    }
    setConnections(r.data?.connections ?? []);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const disconnect = useCallback(
    async (id) => {
      const r = await apiDelete(`/mcp-tokens/connections/${id}`);
      if (!r.ok) return { ok: false, error: r.error?.message || "Couldn't disconnect the app." };
      await refresh();
      return { ok: true };
    },
    [refresh],
  );

  return { connections, error, disconnect };
}
