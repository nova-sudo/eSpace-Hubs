"use client";

/**
 * McpConsentForm — the consent step of MCP sign-in (/oauth/mcp).
 *
 * An AI assistant (Claude.ai, ChatGPT, …) sent the user here from
 * /api/v1/oauth/authorize with a one-time `?request=` id. The form shows
 * who is asking and where the browser will return, lets the user choose
 * read-only or read-and-write and, for a manager, whether to include
 * their team, and on Allow / Deny asks the API for the
 * redirect back to the assistant, then follows it.
 */

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Badge, Button, Checkbox } from "@/components/ui";
import { apiPost } from "@/lib/api-client";
import { useSession } from "@/features/auth";

export function McpConsentForm() {
  const params = useSearchParams();
  const request = params.get("request") || "";
  const { user, loading } = useSession();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [allowWrite, setAllowWrite] = useState(true);
  const [allowTeam, setAllowTeam] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!request || !user) return;
    let cancelled = false;
    void (async () => {
      const r = await apiPost("/oauth/requests/describe", { request });
      if (cancelled) return;
      if (!r.ok) setError(r.error?.message || "Couldn't load this sign-in request.");
      else setInfo(r.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [request, user]);

  async function decide(approve) {
    setBusy(true);
    setError(null);
    const r = await apiPost("/oauth/requests/decide", {
      request,
      approve,
      allowWrite: approve && allowWrite,
      allowTeam: approve && allowTeam,
    });
    if (!r.ok || !r.data?.redirectTo) {
      setBusy(false);
      setError(r.error?.message || "Something went wrong. Try again from your assistant.");
      return;
    }
    window.location.assign(r.data.redirectTo);
  }

  if (loading) return <Panel title="Loading…" body="One moment." />;
  if (!request) {
    return (
      <Panel
        title="Missing sign-in request."
        body="Open this page from your AI assistant's connect button, not directly."
      />
    );
  }
  if (error && !info) return <Panel title="Can't connect." body={error} />;
  if (!info) return <Panel title="Loading…" body="One moment." />;

  const canWrite = info.requestedScopes?.includes("goals:write");

  return (
    <Shell>
      <h1 className="text-[22px] font-bold tracking-[-0.02em] text-fg">
        Connect {info.clientName} to eSpace Hubs?
      </h1>
      <p className="mt-2 text-[13.5px] leading-[1.5] text-muted-fg">
        It will be able to read your goals, their health, your evidence and your weekly
        snapshots, and run the goal analyst and graders for you. Allow this only if you just
        added eSpace Hubs in that assistant yourself.
      </p>

      <div className="mt-5">
        <Row label="App" value={info.clientName} />
        <Row label="Returns to" value={info.redirectHost} />
        <Row label="Your account" value={user?.email ?? ""} />
      </div>

      {canWrite ? (
        <div className="mt-5 flex items-start gap-3 rounded-[var(--radius-lg)] bg-card-alt p-3">
          <Checkbox
            checked={allowWrite}
            onChange={() => setAllowWrite((v) => !v)}
            label="Also allow changes"
          />
          <span className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2 text-[13.5px] font-bold text-fg">
              Also allow changes <Badge tone="lav">Read and write</Badge>
            </span>
            <span className="text-[12.5px] leading-[1.5] text-muted-fg">
              Add and edit goals, log readings, star evidence and answer context questions.
              Every change is recorded like one you made yourself.
            </span>
          </span>
        </div>
      ) : null}

      {info.canShareTeam ? (
        <div className="mt-3 flex items-start gap-3 rounded-[var(--radius-lg)] bg-card-alt p-3">
          <Checkbox checked={allowTeam} onChange={() => setAllowTeam((v) => !v)} label="Include my team" />
          <span className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2 text-[13.5px] font-bold text-fg">
              Include my team <Badge tone="sky">Manager</Badge>
            </span>
            <span className="text-[12.5px] leading-[1.5] text-muted-fg">
              See your direct reports&apos; goals, progress and grades, and what is waiting on
              you. If changes are allowed too, it can also approve trackers and grade goals for
              you.
            </span>
          </span>
        </div>
      ) : null}

      {error ? <p className="mt-4 text-[12.5px] leading-[1.5] text-peach-text">{error}</p> : null}

      <div className="mt-6 flex gap-2">
        <Button type="button" onClick={() => decide(true)} disabled={busy}>
          {busy ? "Connecting…" : "Allow"}
        </Button>
        <Button type="button" variant="soft" onClick={() => decide(false)} disabled={busy}>
          Deny
        </Button>
      </div>
      <p className="mb-0 mt-4 text-[12px] text-muted-fg">
        You can disconnect it any time in Settings, AI assistants.
      </p>
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <div className="mx-auto flex max-w-[480px] flex-col px-4 py-12">
      <div className="rounded-[var(--radius-xl)] bg-card p-7" style={{ boxShadow: "var(--shadow-card)" }}>
        {children}
      </div>
    </div>
  );
}

function Panel({ title, body }) {
  return (
    <Shell>
      <h1 className="text-[22px] font-bold tracking-[-0.02em] text-fg">{title}</h1>
      <p className="mt-2 text-[13.5px] leading-[1.5] text-muted-fg">{body}</p>
    </Shell>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line py-2.5 first:border-t-0 first:pt-0">
      <span className="text-[12px] font-semibold text-muted-fg">{label}</span>
      <span className="text-[13px] text-fg" style={{ overflowWrap: "anywhere" }}>
        {value}
      </span>
    </div>
  );
}
