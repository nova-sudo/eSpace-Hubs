"use client";

/**
 * Binds the submissions model to the app's stores: goal inputs, settle locks,
 * attached files and GitHub links. All shaping happens in submissions-model.
 */

import { useMemo } from "react";
import useSWR from "swr";
import { apiGet } from "@/lib/api-client";
import { fetchInputs, getInputsState, readInputs, useAllGoalInputs } from "@/features/goal-inputs";
import { readLocks, useGoalLocks } from "@/features/goal-locks";
import { useAllMyGithubLinks } from "@/features/github-links";
import { formatExpected } from "./format-expected";
import { buildSubmissionsModel } from "./submissions-model";

/** The API's cap per request. */
const MANIFEST_BATCH = 50;

async function fetchFiles([, ids]) {
  const all = ids.split(",");
  const chunks = [];
  for (let i = 0; i < all.length; i += MANIFEST_BATCH) chunks.push(all.slice(i, i + MANIFEST_BATCH));
  const parts = await Promise.all(
    chunks.map(async (chunk) => {
      const r = await apiGet(`/goal-evidence/manifests?goalIds=${encodeURIComponent(chunk.join(","))}`);
      if (!r.ok) throw new Error(r.error?.message || "Couldn't load attachments.");
      return r.data?.manifests || {};
    }),
  );
  return Object.assign({}, ...parts);
}

/** @param {Array} readings  useGoalReadings() output */
export function useSubmissions(readings) {
  const inputsTick = useAllGoalInputs();
  const locksTick = useGoalLocks();
  const inputs = getInputsState();
  const { links } = useAllMyGithubLinks();
  const rows = useMemo(() => readings.filter((r) => r.level === "L2"), [readings]);
  const ids = rows.map((r) => r.goal.id).join(",");
  const files = useSWR(ids ? ["evidence-files", ids] : null, fetchFiles, { revalidateOnFocus: false });

  const model = useMemo(
    () =>
      buildSubmissionsModel({
        goals: rows.map((r) => ({
          goal: r.goal,
          spec: r.spec,
          objective: r.parentL1,
          expected: formatExpected(r.spec),
        })),
        entriesByGoal: readInputs(),
        filesByGoal: files.data || {},
        links,
        locks: readLocks(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      }),
    // The ticks stand for the stores read inside.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, files.data, links, inputsTick, locksTick],
  );

  return {
    model,
    ready: inputs.fetched,
    error: inputs.fetched ? null : inputs.error,
    retry: fetchInputs,
    filesError: files.error || null,
    retryFiles: () => files.mutate(),
  };
}
