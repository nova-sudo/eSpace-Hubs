/** The evidence document as a .md file. The text itself comes from the packet payload. */

import { renderPacketMarkdown } from "@/features/review-packet";
import { buildReviewDocument } from "./review-document";

/** The document as Markdown, from loose facts (the goals page's export tile). */
export function renderMarkdown({ name, team, level, ...facts }) {
  return renderPacketMarkdown(
    buildReviewDocument({ ...facts, submitter: { displayName: name, level, department: team } }),
  );
}

export function downloadBlob(filename, blob) {
  if (typeof window === "undefined") return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadMarkdown(filename, content) {
  downloadBlob(filename, new Blob([content], { type: "text/markdown;charset=utf-8" }));
}

export function rangeToLabel(range) {
  const now = new Date();
  const d = new Date(now);
  if (range === "30d") d.setDate(d.getDate() - 30);
  if (range === "90d") d.setDate(d.getDate() - 90);
  if (range === "q1") {
    return `Q1 ${now.getFullYear()} · Jan 1 — Mar 31`;
  }
  if (range === "custom") return "Custom";
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} — ${now.toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", year: "numeric" },
  )}`;
}
