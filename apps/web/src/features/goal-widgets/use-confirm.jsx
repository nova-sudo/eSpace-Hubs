"use client";

/** The shared `useConfirm`, for dialogs that stand on top of each other. */

import { useConfirm as useSharedConfirm } from "@/components/ui";
import { useDialogEscape } from "./escape-stack";

export function useConfirm() {
  const { confirm, confirmDialog, asking } = useSharedConfirm();
  // ConfirmDialog closes itself on Escape; this only keeps the key from the
  // dialog underneath.
  useDialogEscape(asking, undefined);
  return { confirm, confirmDialog };
}
