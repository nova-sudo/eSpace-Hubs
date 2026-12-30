/**
 * A file's bytes for drawing it on the page. The API only ever sends a file as
 * a download, so nothing here is opened by the browser itself: a PDF goes to
 * pdf.js, a picture to an <img>, and the rest is shown as plain text.
 */

import { apiGet } from "@/lib/api-client";
import { evidenceFileUrl } from "@/features/goal-widgets";
import { extensionOf } from "./model";

/** The gallery draws a cover and the reader opens the same file: a few stay in memory. */
const KEEP = 16;
const kept = new Map();

function keep(key, load) {
  const have = kept.get(key);
  if (have) return have;
  const p = load();
  kept.set(key, p);
  p.catch(() => kept.delete(key));
  while (kept.size > KEEP) kept.delete(kept.keys().next().value);
  return p;
}

const bytesOf = (file) =>
  keep(file.id, async () => {
    const res = await fetch(evidenceFileUrl(file.id), { credentials: "same-origin" });
    if (!res.ok) throw new Error("Couldn't load this file.");
    return new Uint8Array(await res.arrayBuffer());
  });

const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** An address for an <img>. The caller revokes it. */
export async function imageUrl(file) {
  return URL.createObjectURL(new Blob([await bytesOf(file)], { type: IMAGE_TYPES[extensionOf(file.name)] }));
}

/** An HTML file as its words. The parsed page is never attached, so nothing in it runs or loads. */
function wordsOfPage(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of doc.querySelectorAll("script, style, template, noscript")) el.remove();
  for (const el of doc.querySelectorAll("p, div, li, tr, h1, h2, h3, h4, h5, h6, br")) el.append("\n");
  return doc.body.textContent.replace(/[ \t]+/g, " ").replace(/\s*\n\s*\n\s*/g, "\n\n").trim();
}

/** Longer than this makes the page slow; the file itself is one click away. */
const MAX_TEXT = 100_000;

export async function fileText(file, kind, userId) {
  if (kind === "words") {
    return keep(`words:${file.id}`, async () => {
      const res = await apiGet(`/manager/reports/${encodeURIComponent(userId)}/files/${encodeURIComponent(file.id)}/text`);
      if (!res.ok || !res.data?.text) throw new Error("No text could be read from this file.");
      return res.data.text;
    });
  }
  const text = new TextDecoder().decode(await bytesOf(file));
  return (kind === "page" ? wordsOfPage(text) : text).slice(0, MAX_TEXT);
}

let library = null;
function pdfLibrary() {
  library ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return lib;
  });
  library.catch(() => {
    library = null;
  });
  return library;
}

/** An open PDF. The caller calls `loadingTask.destroy()` when done. */
export async function openPdf(file) {
  const [lib, bytes] = await Promise.all([pdfLibrary(), bytesOf(file)]);
  // pdf.js takes the buffer over, so it gets a copy.
  return lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
}

/** Draw one page at `width` CSS pixels. Returns a function that stops it. */
export function drawPage(page, canvas, width) {
  const base = page.getViewport({ scale: 1 });
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: (width / base.width) * ratio });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const task = page.render({ canvas, viewport });
  task.promise.catch(() => {});
  return { done: task.promise, stop: () => task.cancel() };
}
