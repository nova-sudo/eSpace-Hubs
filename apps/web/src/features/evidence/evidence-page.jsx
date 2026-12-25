"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Card,
  PageContainer,
  PageLoading,
  SegmentedControl,
  useFlyIn,
  usePageStatus,
} from "@/components/ui";
import { useIntegrations } from "@/features/integrations";
import { useSession } from "@/features/auth";
import { useActiveHub, useHubLink } from "@/features/hubs";
import { renderPacketMarkdown, usePacketTemplate } from "@/features/review-packet";
import { useGoals } from "@/features/goals";
import { useGoalWidgetItems } from "@/features/goal-widgets";
import { CONNECT_PATH, readInputsTruncated } from "@/features/goal-inputs";
import { ConfigPanel } from "./config-panel";
import { DocumentPreview } from "./document-preview";
import { PacketDialogs } from "./packet-dialogs";
import { ReviewPrepChecklist } from "./review-prep-checklist";
import { StarredEvidenceCard } from "./starred-evidence-card";
import { LinkedOnGithubCard } from "./linked-on-github-card";
import { GithubCorrelationSection } from "./github-correlation-section";
import { SubmissionsView } from "./submissions-view";
import { SubmitPacketCard } from "./submit-packet-card";
import { nextToFill } from "./submissions-model";
import { toggleEvidence, useStarredEvidence } from "./use-evidence";
import { useMyManager, useMyPackets } from "./use-packets";
import { useSubmissions } from "./use-submissions";
import { useGoalReadings } from "./goal-readings";
import { buildGoalEvidenceGroups } from "./goal-evidence";
import { GoalEvidenceBoard } from "./goal-evidence-board";
import { EvidenceSummary } from "./evidence-summary";
import { downloadMarkdown } from "./markdown-export";
import { buildReviewDocument } from "./review-document";
import { submitChecks } from "./submit-checks";
import { yearToDateLabel } from "@/lib/date";
import { apiGet, apiPost } from "@/lib/api-client";
import { generateEvidencePdf } from "./pdf/generate-pdf";
import { windowsForGoal } from "./packet-windows";

// Stay under the API's 1 MB express.json limit (apps/api/src/app.ts); past
// this the optional v2 markdown side export is dropped from the POST.
const PACKET_BODY_SOFT_LIMIT = 900_000;

const NARRATIVE_DRAFT_KEY = "espace-devhub:evidence-narrative";

const VIEW_OPTIONS = [
  { value: "submissions", label: "Submissions" },
  { value: "objectives", label: "Objectives" },
  { value: "proof", label: "Proof" },
  { value: "compile", label: "Document" },
];

/** "2026-09-29" in the viewer's LOCAL calendar — the same day the
 *  document footer prints (toISOString is UTC, a day off in the evening). */
function localIsoDay(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "jane-doe-review-2026-09-28" — one filename stem for every export. */
function exportStem(name) {
  const slug = (name || "performance")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "performance"}-review-${localIsoDay()}`;
}

export function EvidencePage() {
  const { me } = useIntegrations();
  // The document names the ACCOUNT (Settings → Account), not a provider
  // login — with no code host connected the packet used to read "# — —".
  const { user } = useSession();
  const docName = user?.displayName?.trim() || me?.name || null;
  const docTeam = user?.department?.trim() || me?.team || null;
  const searchParams = useSearchParams();
  const [view, setView] = useState("submissions");
  const link = useHubLink();
  const hub = useActiveHub();
  const [template, setTemplate] = usePacketTemplate();

  // Deep-links: `?view=<one of the views>`, plus the legacy `?print=1`.
  useEffect(() => {
    const asked = searchParams?.get("print") === "1" ? "compile" : searchParams?.get("view");
    if (VIEW_OPTIONS.some((o) => o.value === asked)) setView(asked);
  }, [searchParams]);

  // The reviewee's career level ("Senior engineer"). Empty by default — an
  // unset level is omitted from the document title, not printed as a
  // placeholder.
  const [level, setLevel] = useState("");
  // #238: the narrative used to be bare useState — one navigation away
  // and a half-written review summary was gone. Draft lives in
  // localStorage (wiped on sign-out; the submitted packet is the record).
  // Load on mount (not in the initializer) so server and client render
  // the same empty textarea first — no hydration mismatch.
  const [narrative, setNarrative] = useState("");
  const [draftLoaded, setDraftLoaded] = useState(false);
  useEffect(() => {
    try {
      setNarrative(window.localStorage.getItem(NARRATIVE_DRAFT_KEY) || "");
    } catch {
      /* storage unavailable — start empty */
    }
    setDraftLoaded(true);
  }, []);
  useEffect(() => {
    if (!draftLoaded) return; // never clobber the stored draft with the initial ""
    try {
      if (narrative) window.localStorage.setItem(NARRATIVE_DRAFT_KEY, narrative);
      else window.localStorage.removeItem(NARRATIVE_DRAFT_KEY);
    } catch {
      /* storage unavailable — draft just isn't persisted */
    }
  }, [narrative, draftLoaded]);
  // Goal-oriented review: only the summary narrative + the per-goal readings.
  // (The old integration sections — metrics, PRs, tickets, reviews — are gone;
  // GitHub/Jira aren't tracked anymore.)
  const [include, setInclude] = useState({ narrative: true, goals: true });

  // Goal-oriented data: per-goal readings + the check-in entries the user
  // logged against each goal. Windowed to year-to-date (the L2s are annual
  // goals). useAllGoalInputs subscribes the inputs store so the memo re-reads
  // readInputs() on hydration/change.
  const { ready: goalsReady, loadError, retryLoad, unclassifiedGoals } = useGoalWidgetItems();
  const { allGoals } = useGoals();
  // Goals with no tracker — listed on the board and in the packet (never
  // scored) so a 13-goal year doesn't read as a clean 3-goal one.
  const untracked = useMemo(
    () =>
      (unclassifiedGoals || [])
        .filter((g) => g && g.kind !== "L1")
        .map((g) => ({ id: g.id, title: g.title, l1Title: g.parentL1Title || "" })),
    [unclassifiedGoals],
  );
  const goalReadings = useGoalReadings();
  // Hand-picked proof artifacts (starred PRs/tickets) — rendered in the
  // sidebar card and as the document's "Starred proof" section.
  const starred = useStarredEvidence();
  // Enrichment (verdict, evidence, timing) lives in useGoalReadings now, so the
  // rows already carry everything — this just shelves them by L1.
  const evidence = useMemo(
    () => buildGoalEvidenceGroups(goalReadings, untracked),
    [goalReadings, untracked],
  );

  const rangeLabel = yearToDateLabel();
  // What was sent for each period, and when — the main view's data.
  const submissions = useSubmissions(goalReadings);
  const { model } = submissions;
  // Real hydration signals (goals, specs and entries loaded), NOT emptiness —
  // otherwise an account with nothing in it would load forever.
  const ready = goalsReady && submissions.ready;
  const failure = ready ? null : (goalsReady ? null : loadError) || submissions.error;
  const pageRef = useFlyIn(ready, view);

  // F1 — submission status. The "Review packet" sidebar shows when this
  // document was last submitted; submitting freezes it server-side as a
  // review packet the manager grades against.
  const [submitting, setSubmitting] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  // Every version sent, newest first: {id, submittedAt, hasManager, …}.
  const { packets, add: addPacket } = useMyPackets();
  const lastPacket = packets[0] ?? null;
  const [packetView, setPacketView] = useState({ status: "idle", packet: null, error: null });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  // Who the packet goes to — known BEFORE the first submit (it used to be
  // read off the last packet, so a first-timer was told "your manager, if
  // one is assigned to you"). undefined = still loading, null = none.
  const manager = useMyManager();
  // `?submit=1` (the agent's "send my review") opens the question, once there is
  // a packet to send. It leaves the address at once, so a reload doesn't ask again.
  const askToSubmit = searchParams?.get("submit") === "1";
  const [submitAsked, setSubmitAsked] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!askToSubmit) return;
    setSubmitAsked(true);
    setView("compile");
    router.replace(`${pathname}?view=compile`, { scroll: false });
  }, [askToSubmit, pathname, router]);
  useEffect(() => {
    if (!submitAsked || !ready) return;
    setSubmitAsked(false);
    setConfirmOpen(true);
  }, [submitAsked, ready]);
  const managerName = manager?.displayName || lastPacket?.managerName || null;

  // The one document. The preview, the .md, the PDF and the packet all render
  // it. Reads stores (verdicts, policies, inputs) at call time, so a submit or
  // an export builds it fresh instead of using the preview's memo.
  function buildDocument() {
    return buildReviewDocument({
      include,
      narrative,
      starred,
      goalReadings,
      untracked,
      submitter: { displayName: docName, level: level.trim(), department: docTeam },
      rangeLabel,
      rangeStart: new Date(new Date().getFullYear(), 0, 1),
      rangeEnd: new Date(),
      cycleKey: String(new Date().getFullYear()),
      windowsFor: (goalId, spec) => windowsForGoal(goalId, spec),
    });
  }
  const draft = useDeferredValue(narrative); // typing stays quick on a long document
  const documentPayload = useMemo(
    () => buildDocument(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goalReadings, untracked, starred, include, draft, docName, level, docTeam, rangeLabel],
  );

  // A PR-derived reading whose feed hasn't answered yet ("Still loading").
  // Freezing or exporting it would put that placeholder in the document.
  const readingsPending = goalReadings.some((r) => r.reading?.pending);
  function blockWhilePending() {
    if (!readingsPending) return false;
    toast("Some readings are still loading from your code host", {
      description: "Give it a moment, or the document would say \u201cStill loading\u201d for them.",
    });
    return true;
  }

  async function handleSubmitForReview() {
    if (submitting) return;
    if (blockWhilePending()) return;
    setSubmitting(true);
    const payload = buildDocument();
    const markdown = renderPacketMarkdown(payload);
    const body = { version: 2, template, level, rangeLabel, payload, markdown };
    if (JSON.stringify(body).length > PACKET_BODY_SOFT_LIMIT) {
      delete body.markdown;
      toast.info("Packet is large — the .md side export was skipped.");
    }
    const r = await apiPost("/review-packets", body);
    setSubmitting(false);
    if (!r.ok) {
      toast.error(
        `Couldn't submit: ${r.error?.message || "the server didn't respond"}`,
      );
      return;
    }
    setConfirmOpen(false);
    const packet = r.data?.packet ?? null;
    if (packet) void addPacket(packet);
    // The submit response is meta-only; seed the viewer with what we just
    // sent so "View last submitted packet" is instant for this version.
    setPacketView({
      status: "ready",
      packet: packet ? { ...packet, version: 2, template, payload, markdown: body.markdown } : null,
      error: null,
    });
    if (packet?.hasManager) {
      toast.success("Submitted for review.", {
        description:
          "Your manager can open the frozen document now.",
      });
    } else {
      toast.success("Review packet saved.", {
        description:
          "You have no manager assigned yet. The packet is kept, and a manager sees it once you have one.",
      });
    }
  }

  function handleDownloadMarkdown() {
    if (blockWhilePending()) return;
    downloadMarkdown(`${exportStem(docName)}.md`, renderPacketMarkdown(buildDocument()));
    toast.success("Markdown downloaded");
  }

  async function handleExportPdf() {
    if (generatingPdf) return;
    if (blockWhilePending()) return;
    setGeneratingPdf(true);
    const t = toast.loading("Generating PDF…");
    try {
      const { complete } = await generateEvidencePdf(buildDocument(), `${exportStem(docName)}.pdf`);
      if (complete) toast.success("PDF downloaded", { id: t });
      else {
        toast.warning("PDF downloaded, with some letters missing", {
          id: t,
          description: "The PDF fonts don't have emoji or some scripts. The .md file has all of the text.",
          action: { label: "Download .md", onClick: handleDownloadMarkdown },
        });
      }
    } catch (err) {
      toast.error("PDF export failed", {
        id: t,
        description: `${err?.message || err}. Try Download .md instead. It is the same document.`,
        action: { label: "Download .md", onClick: handleDownloadMarkdown },
      });
    } finally {
      setGeneratingPdf(false);
    }
  }

  // The frozen markdown lives on the server (GET /review-packets/:id),
  // so the viewer works from any device, not just the one that submitted.
  async function openPacketViewer() {
    setViewerOpen(true);
    if (!lastPacket?.id) return;
    if (packetView.status === "ready" && packetView.packet?.id === lastPacket.id) return;
    setPacketView({ status: "loading", packet: null, error: null });
    const r = await apiGet(`/review-packets/${lastPacket.id}`);
    if (r.ok) {
      setPacketView({ status: "ready", packet: r.data?.packet ?? null, error: null });
    } else {
      setPacketView({
        status: "error",
        packet: null,
        error: r.error?.message || "Couldn't load the packet.",
      });
    }
  }

  if (failure) {
    return (
      <PageContainer>
        <LoadError
          title={goalsReady ? "Couldn\u2019t load your submissions" : "Couldn\u2019t load your goals"}
          message={failure.message}
          onRetry={() => {
            if (!goalsReady) retryLoad();
            if (!submissions.ready) void submissions.retry();
          }}
        />
      </PageContainer>
    );
  }
  if (!ready) {
    return (
      <PageContainer>
        <PageLoading title="Evidence" label="Loading evidence" />
      </PageContainer>
    );
  }

  const goalHref = (goalId) => link(`/goals/${encodeURIComponent(goalId)}`);
  const objectives = (allGoals?.l1s || []).filter((l1) => l1.id).map((l1) => ({ id: l1.id, title: l1.title }));
  const next = nextToFill(model.goals);
  const toFill = next?.state === "missing" ? next : null;
  const hasTracked = model.goals.length > 0;
  // A new account: nothing to show, export or submit until it has goals.
  const noGoals = !hasTracked && untracked.length === 0 && starred.length === 0;
  const nothingYet =
    hasTracked &&
    model.counts.sent === 0 &&
    !model.goals.some((g) => g.auto || g.looseFiles.length > 0 || g.periods.some((p) => p.files.length > 0));
  const checks = submitChecks({
    summary: narrative,
    include,
    rows: goalReadings.filter((r) => r.level === "L2"),
    untracked,
  });
  const submitCard = (
    <SubmitPacketCard
      manager={manager}
      managerName={managerName}
      lastPacket={lastPacket}
      template={template}
      setTemplate={setTemplate}
      payload={documentPayload}
      submitting={submitting}
      onSubmit={() => setConfirmOpen(true)}
      onView={() => void openPacketViewer()}
      earlier={packets.slice(1)}
      packetHref={(id) => link(`/packets/${id}`)}
    />
  );

  return (
    // The bottom padding keeps the last row clear of the agent's logo.
    <PageContainer className="pb-36">
      <div ref={pageRef} className="flex flex-col gap-4">
        <div data-fly className="flex flex-wrap items-center gap-x-4 gap-y-2.5 no-print">
          <div className="flex min-w-[180px] flex-1 flex-wrap items-baseline gap-x-3">
            <h1 className="m-0 text-[28px] font-extrabold leading-[1.15] tracking-[-0.03em] text-fg">Evidence</h1>
            <span className="text-[13px] text-muted-fg">{rangeLabel}</span>
          </div>
          {noGoals ? null : (
            <>
              <SegmentedControl ariaLabel="Evidence view" options={VIEW_OPTIONS} value={view} onChange={setView} />
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="soft" size="lg" className="bg-card" onClick={handleDownloadMarkdown}>
                  Download .md
                </Button>
                <Button
                  variant="soft"
                  size="lg"
                  className="bg-card"
                  onClick={() => void handleExportPdf()}
                  disabled={generatingPdf}
                >
                  {generatingPdf ? "Generating…" : "Export PDF"}
                </Button>
                {/* One ink button per view: here it fills, elsewhere it submits. */}
                {view === "submissions" && toFill && !nothingYet ? (
                  <Button as={Link} size="lg" href={goalHref(toFill.goalId)}>
                    Fill a missing period
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </div>

        {readingsPending || submissions.filesError || readInputsTruncated() ? (
          <div className="flex flex-wrap items-center gap-2.5 text-[13px] text-muted-fg no-print">
            {readingsPending ? (
              <span role="status" className="inline-flex items-center gap-2.5 rounded-[var(--radius-pill)] bg-card px-4 py-2">
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--spark-sky)] motion-reduce:animate-none" aria-hidden="true" />
                Some readings are still loading from your code host
              </span>
            ) : null}
            {submissions.filesError ? (
              <span role="alert" className="inline-flex items-center gap-2.5 rounded-[var(--radius-pill)] bg-card px-4 py-2">
                Couldn&apos;t load your attached files
                <button type="button" onClick={submissions.retryFiles} className="link-target font-bold text-fg underline">
                  Retry
                </button>
              </span>
            ) : null}
            {readInputsTruncated() ? (
              <Badge
                tone="lemon"
                title="Your check-in history hit the server's row cap — the oldest entries aren't loaded, so totals and compliance counts read as at-least, not exact."
              >
                History capped
              </Badge>
            ) : null}
          </div>
        ) : null}

        {noGoals ? <NoGoals href={link("/settings?tab=goals")} /> : null}

        {view === "submissions" && !noGoals ? (
          nothingYet ? (
            <NothingYet href={next ? goalHref(next.goalId) : link("/goals")} missing={model.counts.missing} />
          ) : hasTracked ? (
            <SubmissionsView
              model={model}
              readings={goalReadings}
              objectives={objectives}
              goalHref={goalHref}
              connectHref={link(CONNECT_PATH)}
              starredIds={new Set(starred.map((s) => s.id))}
              onStar={toggleEvidence}
            />
          ) : (
            <GoalEvidenceBoard groups={[]} untracked={untracked} goalsHref={link("/goals")} goalHref={goalHref} />
          )
        ) : null}

        {view === "objectives" && !noGoals ? (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <GoalEvidenceBoard
              groups={evidence.groups}
              untracked={untracked}
              goalsHref={link("/goals")}
              goalHref={goalHref}
            />
            <div className="flex flex-col gap-4 no-print">
              <Card data-fly>
                <ReviewPrepChecklist />
              </Card>
              <EvidenceSummary
                rangeLabel={rangeLabel}
                summary={evidence.summary}
                onCompile={() => setView("compile")}
                lastPacket={lastPacket}
              />
              {submitCard}
            </div>
          </div>
        ) : null}

        {view === "proof" && !noGoals ? (
          <>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              <StarredEvidenceCard />
              <LinkedOnGithubCard />
            </div>
            <GithubCorrelationSection />
          </>
        ) : null}

        {view === "compile" && !noGoals ? (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
            <div className="flex flex-col gap-4 no-print">
              <ConfigPanel
                level={level}
                setLevel={setLevel}
                include={include}
                setInclude={setInclude}
                rangeLabel={rangeLabel}
              />
              {submitCard}
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <DocumentPreview
                payload={documentPayload}
                filename={`${exportStem(docName)}.md / .pdf`}
                narrative={narrative}
                setNarrative={setNarrative}
                showSummary={include.narrative}
              />
            </div>
          </div>
        ) : null}
      </div>

      <PacketDialogs
        confirmOpen={confirmOpen}
        onCloseConfirm={() => setConfirmOpen(false)}
        viewerOpen={viewerOpen}
        onCloseViewer={() => setViewerOpen(false)}
        onSubmit={() => void handleSubmitForReview()}
        onRetry={() => void openPacketViewer()}
        submitting={submitting}
        manager={manager}
        managerName={managerName}
        checks={checks}
        hrefs={{ settings: link(CONNECT_PATH), goals: link("/goals") }}
        goalHref={goalHref}
        onWrite={() => {
          setConfirmOpen(false);
          setView("compile");
        }}
        lastPacket={lastPacket}
        packetView={packetView}
        submittedFilename={`${exportStem(docName)}-submitted.md`}
        hub={hub}
      />
    </PageContainer>
  );
}

const CENTRED = "flex min-h-[calc(100dvh-var(--header-height)-240px)] flex-col items-center justify-center";

/** The page failed: a centred card with the retry, and the agent's logo turns orange. */
function LoadError({ title, message, onRetry }) {
  usePageStatus("error");
  return (
    <div className={CENTRED}>
      <h1 className="sr-only">Evidence</h1>
      <Card role="alert" padding={28} className="flex w-full max-w-[520px] flex-col items-center gap-2 text-center">
        <h2 className="m-0 text-[19px] font-extrabold tracking-[-0.02em] text-peach-text">{title}</h2>
        <p className="m-0 text-[13.5px] leading-[1.5] text-muted-fg">
          {message || "The server didn't respond. Check your connection and try again."}
        </p>
        <Button size="lg" className="mt-2" onClick={onRetry}>
          Retry
        </Button>
      </Card>
    </div>
  );
}

/** A brand-new account: evidence starts with goals. */
function NoGoals({ href }) {
  return (
    <div className={CENTRED}>
      <Card data-fly padding={28} className="flex w-full max-w-[520px] flex-col items-center gap-2 text-center">
        <h2 className="m-0 text-[19px] font-extrabold tracking-[-0.02em] text-fg">Evidence starts with your goals.</h2>
        <p className="m-0 text-[13.5px] leading-[1.5] text-muted-fg">
          Add or import them, and what you log for each goal collects here, ready for your review.
        </p>
        <Button as={Link} href={href} size="lg" className="mt-2">
          Add or import goals
        </Button>
      </Card>
    </div>
  );
}

/** A new account: trackers exist, but no period has been submitted. */
function NothingYet({ href, missing }) {
  return (
    <div className={CENTRED}>
      <Card data-fly padding={28} className="flex w-full max-w-[520px] flex-col items-center gap-2 text-center">
        <h2 className="m-0 text-[19px] font-extrabold tracking-[-0.02em] text-fg">Nothing submitted yet.</h2>
        <p className="m-0 text-[13.5px] leading-[1.5] text-muted-fg">
          Evidence builds itself from what you submit for each period. Fill your first period and it appears here.
          {missing ? ` ${missing} ${missing === 1 ? "period is" : "periods are"} already past due.` : ""}
        </p>
        <Button as={Link} href={href} size="lg" className="mt-2">
          Fill a period
        </Button>
      </Card>
    </div>
  );
}
