"use client";

import { clsx } from "clsx";
import { Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PipelineStep } from "@/lib/domain/types";

export type StepState = { status: "pending" | "active" | "done"; detail?: string };

const STEPS: { key: PipelineStep; label: string; hint: string }[] = [
  { key: "parse", label: "Parsing", hint: "Splitting both transcripts into numbered Q/A pairs" },
  { key: "detect", label: "Finding candidates", hint: "The model proposes pairs that may conflict" },
  { key: "verify", label: "Verifying quotes", hint: "Every quote is checked word for word against the transcript" },
  { key: "score", label: "Scoring", hint: "Rules classify each pair and compute confidence and severity" },
];

export function ProgressView({
  steps,
  startedAt,
  mode,
  onCancel,
}: {
  steps: Record<PipelineStep, StepState>;
  startedAt: number;
  mode: "live" | "demo" | null;
  onCancel: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const elapsed = Math.max(0, (now - startedAt) / 1000);
  const detecting = steps.detect.status === "active";

  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-center px-4 py-16 animate-fade-in" role="status" aria-live="polite">
      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-3">Analysing</p>
      <h1 className="mt-1 font-serif text-[26px] font-semibold text-ink">Reading both depositions</h1>
      <ol className="mt-7 overflow-hidden rounded-md border border-rule bg-surface">
        {STEPS.map((s, i) => {
          const st = steps[s.key];
          return (
            <li key={s.key} className={clsx("flex gap-3.5 px-4 py-3.5", i > 0 && "border-t border-rule")}>
              <span
                className={clsx(
                  "mt-[1px] flex size-[22px] shrink-0 items-center justify-center rounded-full border text-[11px] font-mono",
                  st.status === "done" && "border-ok bg-ok text-white",
                  st.status === "active" && "border-accent text-accent",
                  st.status === "pending" && "border-rule-strong text-ink-4",
                )}
              >
                {st.status === "done" ? (
                  <Check aria-hidden className="size-3.5" strokeWidth={3} />
                ) : st.status === "active" ? (
                  <Loader2 aria-hidden className="size-3.5 animate-spin" />
                ) : (
                  i + 1
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className={clsx("text-[14px] font-medium", st.status === "pending" ? "text-ink-3" : "text-ink")}>
                    {s.label}
                  </span>
                  {st.detail ? <span className="truncate text-[12px] text-ink-3">{st.detail}</span> : null}
                </div>
                <p className="text-[12.5px] text-ink-3">{s.hint}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-4 flex items-center justify-between text-[12.5px] text-ink-3">
        <span className="tabular-nums">
          {elapsed.toFixed(0)}s elapsed
          {detecting && mode === "live" && elapsed > 8 ? " · the model step usually takes 15 to 45 seconds" : ""}
        </span>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
