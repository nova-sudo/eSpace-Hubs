"use client";

/**
 * QR + manual-entry secret for adding eSpace Hubs to an authenticator
 * app. A phone can't scan its own screen: there the panel leads with a link
 * that opens the authenticator app (otpauth://), and the secret copies. Shared by first-time enrolment (TotpSetupForm) and "Move to a
 * new phone" (MoveTwoFactorDialog).
 *
 * The QR is rendered client-side with the `qrcode` package. The
 * otpauth URL carries the user's email + raw secret, so it must never
 * be sent to a third-party QR service — encoding stays in the browser.
 */

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Button, Label } from "@/components/ui";
import { cn } from "@/lib/cn";

/**
 * Render an otpauth:// URL to a PNG data URL.
 * Returns `{ status: "pending" | "ready" | "failed", dataUrl }` — "pending"
 * until the async render for THIS url settles, so the panel can show a
 * placeholder instead of a false "QR rendering failed" on every first paint.
 */
export function useTotpQrDataUrl(otpauthUrl) {
  // The result is tagged with the url it was rendered from; a result for
  // another url (or none yet) reads as pending.
  const [result, setResult] = useState({ url: null, dataUrl: "", failed: false });
  useEffect(() => {
    if (!otpauthUrl) return undefined;
    let cancelled = false;
    (async () => {
      try {
        // No explicit `color` override — the library's default pure
        // black/white gives the best scan contrast, and a QR code's
        // pixels aren't a themed UI surface anyway.
        const dataUrl = await QRCode.toDataURL(otpauthUrl, {
          errorCorrectionLevel: "M",
          margin: 1,
          width: 220,
        });
        if (!cancelled) setResult({ url: otpauthUrl, dataUrl, failed: false });
      } catch {
        // Non-fatal — the manual-entry secret still lets the user finish.
        if (!cancelled) setResult({ url: otpauthUrl, dataUrl: "", failed: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [otpauthUrl]);
  if (!otpauthUrl) return { status: "failed", dataUrl: "" };
  if (result.url !== otpauthUrl) return { status: "pending", dataUrl: "" };
  return result.failed ? { status: "failed", dataUrl: "" } : { status: "ready", dataUrl: result.dataUrl };
}

export function TotpSecretPanel({ otpauthUrl, secret, className = "mb-5" }) {
  const qr = useTotpQrDataUrl(otpauthUrl);
  const formatted = useMemo(() => formatTotpSecret(secret), [secret]);

  const [copied, setCopied] = useState(false);

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Press and hold the secret to select it.");
    }
  }

  return (
    <div className={cn("flex flex-col gap-4 rounded-[var(--radius-lg)] bg-card-alt p-4", className)}>
      {/* Only where the app and this page can be on the same device. */}
      {otpauthUrl ? (
        <div className="hidden max-sm:block pointer-coarse:block">
          <Button as="a" href={otpauthUrl} size="lg" variant="soft" className="w-full bg-card">
            <ExternalLink size={15} aria-hidden="true" />
            Open in authenticator app
          </Button>
          <p className="m-0 mt-1.5 text-[12px] leading-[1.45] text-muted-fg">
            If nothing opens, copy the secret below into the app.
          </p>
        </div>
      ) : null}

      <div className="flex items-start gap-4">
        {qr.status === "ready" ? (
          <img
            src={qr.dataUrl}
            alt="QR code for your authenticator app"
            width={96}
            height={96}
            className="block shrink-0 rounded-[var(--radius-md)] bg-white p-2"
          />
        ) : qr.status === "pending" ? (
          <div
            role="status"
            aria-label="Making the QR code"
            className="h-24 w-24 shrink-0 animate-pulse rounded-[var(--radius-md)] bg-card"
          />
        ) : (
          <div className="flex h-24 w-24 shrink-0 items-center text-center text-[11px] text-muted-fg">
            The QR code couldn&apos;t be drawn. Use the secret.
          </div>
        )}

        <div className="min-w-0">
          <Label>Can&apos;t scan? Use this secret</Label>
          <code className="mt-1 block break-words font-mono text-[12px] leading-[1.5] text-fg">{formatted}</code>
          <Button type="button" size="sm" variant="soft" className="mt-2 bg-card" onClick={() => void copySecret()}>
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span aria-live="polite">{copied ? "Copied" : "Copy secret"}</span>
          </Button>
          <div className="mt-2 text-[12px] leading-[1.45] text-muted-fg">
            If the app asks: time-based, SHA-1, 6 digits, 30 seconds.
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Pretty-print the base32 secret in groups of four for manual entry.
 * Authenticator apps strip whitespace; humans typing 32 chars benefit
 * from chunking.
 */
export function formatTotpSecret(s) {
  if (!s) return "";
  return s.replace(/(.{4})/g, "$1 ").trim();
}
