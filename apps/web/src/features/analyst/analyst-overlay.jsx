"use client";

import { useAnalyst } from "./analyst-provider";

/** The analyst, from the first time it is opened on this page. Until then nothing of it is loaded or drawn. */
export function AnalystOverlay() {
  const { Page } = useAnalyst();
  return Page ? <Page /> : null;
}
