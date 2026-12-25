"use client";

/**
 * Client-side PDF generation for the evidence export.
 *
 * @react-pdf/renderer and the document tree are DYNAMICALLY imported so the
 * (heavy) PDF stack stays out of the SSR bundle and the initial page load —
 * it's only fetched when the user actually exports. Produces a Blob in the
 * browser (no server round-trip, honoring the "data never leaves the browser"
 * contract) and downloads it like the markdown.
 */

import { createElement } from "react";
import { downloadBlob } from "../markdown-export";
import { unprintable } from "./pdf-text";

/**
 * @param {object} payload  the review document (`buildReviewDocument`, or a frozen packet's)
 * @returns {Promise<{ complete: boolean }>} `complete` is false when some text
 *          needed letters the PDF font doesn't have
 */
export async function generateEvidencePdf(payload, filename = "performance-review.pdf", { at } = {}) {
  if (typeof window === "undefined") return { complete: true };
  const [{ pdf, Font }, { EvidencePdfDocument }, { registerPdfFonts }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("./evidence-pdf-document.jsx"),
    import("./pdf-fonts"),
  ]);
  registerPdfFonts(Font);
  downloadBlob(filename, await pdf(createElement(EvidencePdfDocument, { payload, at })).toBlob());
  return { complete: !unprintable(payload) };
}
