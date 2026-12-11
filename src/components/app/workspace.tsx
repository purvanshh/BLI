"use client";

import { clsx } from "clsx";
import { AlertOctagon, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppHeader } from "@/components/app/app-header";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ProgressView, type StepState } from "@/components/app/progress-view";
import { Toast } from "@/components/app/toast";
import { EMPTY_DRAFT, InputView, type InputDraft } from "@/components/input/input-view";
import { ResultsView, type CaseInfo } from "@/components/review/results-view";
import { Button } from "@/components/ui/button";
import { ClientAnalysisError, requestAnalysis } from "@/lib/client/analyze-client";
import { loadJSON, removeKey, saveJSON } from "@/lib/client/storage";
import type { AnalysisResult, PipelineStep } from "@/lib/domain/types";
import { SAMPLE } from "@/lib/sample";

type View = "input" | "running" | "results";

interface SavedResult {
  result: AnalysisResult;
  caseInfo: CaseInfo;
}

const INITIAL_STEPS: Record<PipelineStep, StepState> = {
  parse: { status: "pending" },
  detect: { status: "pending" },
  verify: { status: "pending" },
  score: { status: "pending" },
};

function sampleDraft(): InputDraft {
  return {
    a: { ...SAMPLE.a },
    b: { ...SAMPLE.b },
    keyEntities: SAMPLE.keyEntities,
  };
}

function hasContent(d: InputDraft) {
  return Boolean(d.a.text.trim() || d.b.text.trim());
}

/**
 * The whole client app: input -> running -> results. Rendered only in the
 * browser (see page.tsx), so it can read saved state synchronously and a
 * refresh never loses pasted transcripts or the last analysis.
 */
export function Workspace() {
  const [draft, setDraft] = useState<InputDraft>(() => loadJSON<InputDraft>("draft") ?? EMPTY_DRAFT);
  const [saved, setSaved] = useState<SavedResult | null>(() => loadJSON<SavedResult>("result"));
  const [view, setView] = useState<View>(() => (loadJSON<View>("view") === "results" && loadJSON("result") ? "results" : "input"));
  const [status, setStatus] = useState<{ mode: "live" | "demo"; model: string | null } | null>(null);
  const [steps, setSteps] = useState(INITIAL_STEPS);
  const [startedAt, setStartedAt] = useState(0);
  const [error, setError] = useState<{ message: string; code: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | "sample" | "new">(null);
  const abortRef = useRef<AbortController | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => saveJSON("draft", draft), [draft]);
  useEffect(() => saveJSON("view", view === "running" ? "input" : view), [view]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { mode: "live" | "demo"; model: string | null } | null) => {
        if (!cancelled && s) setStatus(s);
      })
      .catch(() => {
        // Status is informational; the analyze call reports real failures.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const analyze = async () => {
    setError(null);
    setSteps(INITIAL_STEPS);
    setStartedAt(Date.now());
    setView("running");
    window.scrollTo({ top: 0 });

    const controller = new AbortController();
    abortRef.current = controller;
    const caseInfo: CaseInfo = {
      witnessA: draft.a.witness.trim(),
      witnessB: draft.b.witness.trim(),
      dateA: draft.a.date.trim(),
      dateB: draft.b.date.trim(),
    };
    try {
      const result = await requestAnalysis(
        { a: draft.a, b: draft.b, keyEntities: draft.keyEntities },
        (step, st, detail) => setSteps((prev) => ({ ...prev, [step]: { status: st, detail } })),
        controller.signal,
      );
      const next = { result, caseInfo };
      setSaved(next);
      saveJSON("result", next);
      setView("results");
    } catch (err) {
      if (controller.signal.aborted) {
        setView("input");
        return;
      }
      setError(
        err instanceof ClientAnalysisError
          ? { message: err.message, code: err.code }
          : { message: "Something went wrong. Try again.", code: "unknown" },
      );
      setView("input");
    } finally {
      abortRef.current = null;
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    notify("Analysis cancelled.");
  };

  const loadSample = () => {
    setDraft(sampleDraft());
    setError(null);
    setConfirm(null);
    notify("Sample transcripts loaded.");
  };

  const startNew = () => {
    setDraft(EMPTY_DRAFT);
    setSaved(null);
    removeKey("result");
    setError(null);
    setConfirm(null);
    setView("input");
  };

  const mode = status?.mode ?? null;

  return (
    <div className={clsx("flex min-h-dvh flex-col print:block print:h-auto print:overflow-visible", view === "results" && "lg:h-dvh lg:min-h-0 lg:overflow-hidden")}>
      <AppHeader
        mode={mode}
        model={status?.model ?? null}
        view={view}
        onEdit={() => setView("input")}
        onNew={() => setConfirm("new")}
      />

      <main id="main" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
        {view === "running" ? (
          <ProgressView steps={steps} startedAt={startedAt} mode={mode} onCancel={cancel} />
        ) : view === "results" && saved ? (
          <ResultsView key={saved.result.meta.analyzedAt} result={saved.result} caseInfo={saved.caseInfo} onNotify={notify} />
        ) : (
          <>
            {error ? (
              <div className="mx-auto w-full max-w-[1280px] px-4 pt-6 sm:px-6" role="alert">
                <div className="flex flex-wrap items-start gap-3 rounded-md border border-direct-rule bg-direct-soft px-4 py-3">
                  <AlertOctagon aria-hidden className="mt-[2px] size-4 shrink-0 text-danger" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold text-ink">The analysis did not finish</p>
                    <p className="mt-0.5 text-[13.5px] text-ink-2">{error.message}</p>
                  </div>
                  <div className="flex gap-2">
                    {saved ? (
                      <Button size="sm" variant="ghost" onClick={() => { setError(null); setView("results"); }}>
                        Back to last results
                      </Button>
                    ) : null}
                    <Button size="sm" variant="secondary" onClick={analyze}>
                      <RotateCcw aria-hidden className="size-3.5" />
                      Run the comparison again
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
            {saved && !error ? (
              <div className="mx-auto w-full max-w-[1280px] px-4 pt-6 sm:px-6">
                <p className="text-[13px] text-ink-3">
                  Editing inputs.{" "}
                  <button type="button" className="font-medium text-accent underline underline-offset-2" onClick={() => setView("results")}>
                    Return to the last results
                  </button>{" "}
                  or run a new analysis below.
                </p>
              </div>
            ) : null}
            <InputView
              draft={draft}
              mode={mode}
              onChange={(d) => {
                setDraft(d);
                if (error?.code === "demo_mismatch" || error?.code === "no_pairs") setError(null);
              }}
              onLoadSample={() => (hasContent(draft) && !isSameAsSample(draft) ? setConfirm("sample") : loadSample())}
              onAnalyze={analyze}
            />
          </>
        )}
      </main>

      <ConfirmDialog
        open={confirm === "sample"}
        title="Replace the current transcripts?"
        body="Loading the sample replaces the text, witness names and dates you have entered. This cannot be undone."
        confirmLabel="Load the sample case"
        onConfirm={loadSample}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "new"}
        title="Start a new comparison?"
        body="This clears both transcripts and the current results. Copy or download the memo first if you need it."
        confirmLabel="Clear and start over"
        onConfirm={startNew}
        onCancel={() => setConfirm(null)}
      />
      <Toast message={toast} />
    </div>
  );
}

function isSameAsSample(d: InputDraft) {
  return d.a.text === SAMPLE.a.text && d.b.text === SAMPLE.b.text;
}
