"use client";

/**
 * Ask before something that can't be undone, in the app's own dialog.
 *
 *   const { confirm, confirmDialog } = useConfirm();
 *   if (!(await confirm({ title: "Discard your changes?", confirmLabel: "Discard" }))) return;
 *   return <> … {confirmDialog} </>;
 *
 * `variant` is the confirming button's (danger unless said otherwise).
 * `asking` says whether the question is up.
 */

import { useCallback, useState } from "react";
import { ConfirmDialog } from "./confirm-dialog";

export function useConfirm() {
  const [ask, setAsk] = useState(null);

  const confirm = useCallback(
    (question) => new Promise((resolve) => setAsk({ ...question, resolve })),
    [],
  );
  const answer = (yes) => {
    setAsk(null);
    ask?.resolve(yes);
  };

  const confirmDialog = ask ? (
    <ConfirmDialog
      open
      title={ask.title}
      body={ask.body}
      confirmLabel={ask.confirmLabel}
      cancelLabel={ask.cancelLabel}
      variant={ask.variant}
      onConfirm={() => answer(true)}
      onClose={() => answer(false)}
    />
  ) : null;

  return { confirm, confirmDialog, asking: ask != null };
}
