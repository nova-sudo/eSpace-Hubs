/**
 * The one way to reach the document parser from code the web build can see.
 *
 * The parser is loaded through an edge the bundler is told to ignore, so the
 * caller's module graph never reaches run-in-worker.ts's `new Worker(...)`.
 * A plain `await import()` is NOT enough — a dynamic import is still a static
 * edge, and Turbopack follows it, then chokes trying to build a context
 * module around the runtime-computed worker path.
 *
 * This is server-only code by nature (worker_threads + binary parsers) and
 * could never run in the bundled Next serverless context regardless: the
 * worker file simply isn't there. Excluding it is the correct outcome, not a
 * workaround — it is only ever reached in the real API process.
 */

import type { ExtractResult } from "./limits.js";

export async function extractDocumentLazily(buffer: Buffer, filename: string, mime: string): Promise<ExtractResult> {
  const extractModule = "./index.js";
  const { extractDocument } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ extractModule);
  return extractDocument(buffer, filename, mime);
}
