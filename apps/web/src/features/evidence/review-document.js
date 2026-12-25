/**
 * The review document, built once. The preview, the .md, the PDF and the
 * submitted packet are all drawn from what this returns, so they can't say
 * different things. A section that is switched off isn't in it at all.
 */

import { buildPacketPayload } from "@/features/review-packet";
import { applySections } from "./document-sections";

export function buildReviewDocument({ include, narrative, starred, ...facts }) {
  return buildPacketPayload(applySections({ include, narrative, starred, ...facts }));
}
