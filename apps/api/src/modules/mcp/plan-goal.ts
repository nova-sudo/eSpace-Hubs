/**
 * Which goals are someone's own development plan. Their tracker is built from
 * the plan document (its periods, milestones and deliverables), so setup asks
 * for the document instead of guessing a tracker from the goal's title.
 */

import { isDocumentUploadAllowed } from "../../lib/ai-document-policy.js";
import { DEFAULT_ENGAGEMENT, type Engagement, type User } from "../../db/types.js";

const PLAN = /\bPDPs?\b|\b(personal(i[sz]ed)?|professional|individual)\s+(professional\s+)?development\s+plans?\b/i;
/** "85% of staff complete their PDPs" measures other people, not one plan. */
const OTHER_PEOPLE = /\b(staff|team|teams|employees|reports|reportees|members|engineers)\b/i;

export const isDevelopmentPlan = (title: string): boolean => PLAN.test(title) && !OTHER_PEOPLE.test(title);

/** Some engagements may not send documents to the AI; they describe the tracker instead. */
export const canUsePlanDocument = (user: Pick<User, "engagement">): boolean =>
  isDocumentUploadAllowed((user.engagement ?? DEFAULT_ENGAGEMENT) as Engagement);

export const PLAN_DOCUMENT_TYPES = "PDF, Word, Excel or CSV";
