"use client";

/**
 * Settings → AI assistants. Connect Claude Code, Cursor or any MCP client
 * to eSpace Hubs: the endpoint URL, a personal access token (shown once),
 * copy-paste setup, and the list of active tokens with revoke.
 *
 * A token is read-only by default. "Read and write" also lets the
 * assistant add and edit goals, record readings, star evidence and answer
 * context questions; every write shows up here like one made by hand.
 */

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Field,
  IconButton,
  Input,
  Section,
  Select,
  TileState,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  ACCESS_OPTIONS,
  EXPIRY_OPTIONS,
  accessLabel,
  claudeCodeCommand,
  jsonConfig,
  mcpUrl,
} from "./mcp-setup.js";
import { useMcpTokens } from "./use-mcp-tokens.js";

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied.`);
  } catch {
    toast.error("Couldn't copy. Select the text and copy it instead.");
  }
}

function CodeBlock({ text, label }) {
  return (
    <div className="flex items-start gap-2 rounded-[var(--radius-lg)] bg-card-alt p-3">
      <pre className="m-0 min-w-0 flex-1 overflow-x-auto whitespace-pre font-mono text-[12.5px] leading-[1.5] text-fg">
        {text}
      </pre>
      <IconButton label={`Copy ${label}`} onClick={() => copy(text, label)}>
        <Copy size={15} />
      </IconButton>
    </div>
  );
}

function useOrigin() {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  return origin;
}

export function AiAssistantsPanel() {
  const origin = useOrigin();
  const url = mcpUrl(origin);
  const { tokens, error, create, revoke } = useMcpTokens();
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("90");
  const [access, setAccess] = useState("read");
  const [creating, setCreating] = useState(false);
  const [fresh, setFresh] = useState(null); // one-time plaintext token
  const [revokingId, setRevokingId] = useState(null);

  async function handleCreate(e) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setCreating(true);
    const days = EXPIRY_OPTIONS.find((o) => o.value === expiry)?.days ?? 90;
    const r = await create({ name: trimmed, expiresInDays: days, access });
    setCreating(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setFresh(r.token);
    setName("");
  }

  async function handleRevoke(t) {
    const ok = window.confirm(
      `Revoke "${t.name}"? Any assistant using it loses access right away.`,
    );
    if (!ok) return;
    setRevokingId(t.id);
    const r = await revoke(t.id);
    setRevokingId(null);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success(`${t.name} revoked.`);
  }

  const token = fresh || undefined;

  return (
    <div className="flex flex-col gap-2">
      <Section title="Your MCP link">
        <p className="mb-3 mt-0 max-w-[640px] text-[14px] leading-[1.5] text-muted-fg">
          Add this link to an AI assistant that supports MCP. It can then read your goals,
          their health, your evidence and your weekly snapshots, and tell you what to work on
          next. It can also check your plan, show what the next tier needs, and run the eSpace
          Hubs goal analyst and graders (these save nothing). With a read and write token it can also add goals, log readings and star
          evidence for you.
        </p>
        <CodeBlock text={url} label="link" />
      </Section>

      <Section title="Create a token">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3">
          <Field label="Name" className="min-w-[220px] flex-1">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Claude Code on my laptop"
              maxLength={80}
            />
          </Field>
          <Field label="Access">
            <Select value={access} onChange={(e) => setAccess(e.target.value)} aria-label="Access">
              {ACCESS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Expires">
            <Select value={expiry} onChange={(e) => setExpiry(e.target.value)} aria-label="Expires">
              {EXPIRY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" disabled={creating || !name.trim()}>
            {creating ? "Creating…" : "Create token"}
          </Button>
        </form>

        {fresh ? (
          <Card className="mt-4 flex flex-col gap-3 p-5">
            <div className="flex items-center gap-2">
              <Badge tone="lemon">Shown once</Badge>
              <span className="text-[14px] font-bold text-fg">
                Copy your token now. You won&apos;t see it again.
              </span>
            </div>
            <CodeBlock text={fresh} label="token" />
          </Card>
        ) : null}
      </Section>

      <Section title="Set up your assistant">
        <div className="flex flex-col gap-4">
          <div>
            <div className="mb-1.5 text-[14px] font-bold text-fg">Claude Code</div>
            <CodeBlock text={claudeCodeCommand(url, token)} label="command" />
          </div>
          <div>
            <div className="mb-1.5 text-[14px] font-bold text-fg">
              Cursor, Windsurf and other MCP clients
            </div>
            <CodeBlock text={jsonConfig(url, token)} label="config" />
          </div>
          <p className="m-0 text-[12.5px] text-muted-fg">
            Signing in from Claude.ai and ChatGPT connectors with just the link is coming next.
          </p>
        </div>
      </Section>

      <Section title="Active tokens">
        <TokenList tokens={tokens} error={error} revokingId={revokingId} onRevoke={handleRevoke} />
      </Section>
    </div>
  );
}

function TokenList({ tokens, error, revokingId, onRevoke }) {
  if (tokens === null) return <TileState kind="loading" message="Loading tokens…" />;
  if (error) return <TileState kind="error" message={error} />;
  if (tokens.length === 0) {
    return <TileState kind="empty" message="No tokens yet." sub="Create one above to connect an assistant." />;
  }
  return (
    <Card className="p-0">
      {tokens.map((t, i) => (
        <div
          key={t.id}
          className={cn(
            "flex items-center justify-between gap-4 px-5 py-4",
            i > 0 && "border-t border-line",
          )}
        >
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[14.5px] font-bold text-fg">{t.name}</span>
              <Badge tone="neutral" className="font-mono">
                {t.prefix}…
              </Badge>
              <Badge tone={t.scopes?.includes("goals:write") ? "lav" : "sky"}>
                {accessLabel(t.scopes)}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-muted-fg">
              <span>Created: {new Date(t.createdAt).toLocaleDateString()}</span>
              <span>
                Last used: {t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString() : "Never"}
                {t.lastClient ? ` · ${t.lastClient}` : ""}
              </span>
              <span>
                Expires: {t.expiresAt ? new Date(t.expiresAt).toLocaleDateString() : "Never"}
              </span>
            </div>
          </div>
          <IconButton
            label={revokingId === t.id ? "Revoking…" : `Revoke ${t.name}`}
            onCard
            onClick={() => onRevoke(t)}
            disabled={revokingId === t.id}
          >
            <Trash2 size={15} />
          </IconButton>
        </div>
      ))}
    </Card>
  );
}
