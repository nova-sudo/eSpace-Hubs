"use client";

/**
 * Close handling shared by the two dialogs that show freshly minted backup
 * codes (move-to-a-new-phone, regenerate). By the time the codes are on
 * screen the server has already revoked the old ones, so a stray Escape or
 * backdrop click must not throw them away.
 *
 *   - While a request is in flight, Escape / backdrop / X do nothing — the
 *     result (a new secret, new codes) must land in an open dialog.
 *   - While codes are shown and have not been copied or downloaded, closing
 *     asks first: render `<ConfirmDialog {...leave} />` beside the dialog. The explicit "I've saved these" button closes directly.
 *   - `requestGen` changes on every open and close; a handler compares the
 *     value it captured before `await` so a late response never repopulates
 *     a closed (or re-opened) dialog.
 */

import { useCallback, useEffect, useRef, useState } from "react";

/** Copy of the question; the dialog spreads `leave` over it. */
const UNSAVED_CODES = {
  title: "Close without saving your codes?",
  body: "You haven't copied or downloaded these backup codes, and they won't be shown again.",
  confirmLabel: "Close anyway",
  cancelLabel: "Keep them open",
};

export function useCodesDialogClose({ open, onClose, submitting, codesShown, codesSaved }) {
  const genRef = useRef(0);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    genRef.current += 1;
  }, [open]);

  const requestClose = useCallback(() => {
    if (submitting) return;
    if (codesShown && !codesSaved) {
      setAsking(true);
      return;
    }
    onClose?.();
  }, [submitting, codesShown, codesSaved, onClose]);

  useEffect(() => {
    // While the question is up, Escape answers it (ConfirmDialog listens).
    if (!open || asking) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, asking, requestClose]);

  /** Snapshot before an await; `isCurrent(snap)` after it. */
  const snapshot = useCallback(() => genRef.current, []);
  const isCurrent = useCallback((snap) => snap === genRef.current, []);

  const leave = {
    ...UNSAVED_CODES,
    open: open && asking,
    onClose: () => setAsking(false),
    onConfirm: () => {
      setAsking(false);
      onClose?.();
    },
  };

  return { requestClose, leave, snapshot, isCurrent };
}
