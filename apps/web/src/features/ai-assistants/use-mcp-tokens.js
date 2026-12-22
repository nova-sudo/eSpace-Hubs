"use client";

/**
 * Data layer for MCP access tokens (Settings → AI assistants).
 *
 *   GET    /api/v1/mcp-tokens       — active tokens (never the secret)
 *   POST   /api/v1/mcp-tokens       — create; the response carries the
 *                                     plaintext token, shown once
 *   DELETE /api/v1/mcp-tokens/:id   — revoke
 */

import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost } from "@/lib/api-client";

export function useMcpTokens() {
  const [tokens, setTokens] = useState(null); // null = loading
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    setError(null);
    const r = await apiGet("/mcp-tokens");
    if (!r.ok) {
      setError(r.error?.message || "Couldn't load your tokens.");
      setTokens([]);
      return;
    }
    setTokens(r.data?.tokens ?? []);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Returns `{ ok, token?, error? }`; `token` is the one-time plaintext. */
  const create = useCallback(
    async ({ name, expiresInDays, access, team = false }) => {
      const r = await apiPost("/mcp-tokens", { name, expiresInDays, access, team });
      if (!r.ok) return { ok: false, error: r.error?.message || "Couldn't create the token." };
      await refresh();
      return { ok: true, token: r.data?.token };
    },
    [refresh],
  );

  const revoke = useCallback(
    async (id) => {
      const r = await apiDelete(`/mcp-tokens/${id}`);
      if (!r.ok) return { ok: false, error: r.error?.message || "Couldn't revoke the token." };
      await refresh();
      return { ok: true };
    },
    [refresh],
  );

  return { tokens, error, create, revoke };
}
