"use client";

import { ArrowRight, BookOpenText, Info } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label, TextInput } from "@/components/ui/field";
import { Kbd } from "@/components/ui/kbd";
import { MAX_TRANSCRIPT_CHARS, type Side } from "@/lib/domain/types";
import { parseTranscript, readCaption } from "@/lib/pipeline/parse";
import { isSampleInput } from "@/lib/sample";
import { DepositionPanel, type DepositionDraft } from "./deposition-panel";

export interface InputDraft {
  a: DepositionDraft;
  b: DepositionDraft;
  keyEntities: string;
}

export const EMPTY_DRAFT: InputDraft = {
  a: { witness: "", date: "", text: "" },
  b: { witness: "", date: "", text: "" },
  keyEntities: "",
};

export function InputView({
  draft,
  mode,
  onChange,
  onLoadSample,
  onAnalyze,
}: {
  draft: InputDraft;
  mode: "live" | "demo" | null;
  onChange: (next: InputDraft) => void;
  onLoadSample: () => void;
  onAnalyze: () => void;
}) {
  const [attempted, setAttempted] = useState(false);
  const parsedA = useMemo(() => parseTranscript(draft.a.text, "A"), [draft.a.text]);
  const parsedB = useMemo(() => parseTranscript(draft.b.text, "B"), [draft.b.text]);

  const errorFor = (d: DepositionDraft, pairs: number): string | null => {
    if (!attempted) return null;
    if (!d.text.trim()) return "Paste or upload this transcript.";
    if (d.text.length > MAX_TRANSCRIPT_CHARS) return null; // Shown by the panel.
    if (pairs === 0) return "No Q/A pairs found. Each question must start with “Q:” and each answer with “A:”.";
    return null;
  };
  const errA = errorFor(draft.a, parsedA.pairs.length);
  const errB = errorFor(draft.b, parsedB.pairs.length);

  const bothParsed = parsedA.pairs.length > 0 && parsedB.pairs.length > 0;
  const tooLong = draft.a.text.length > MAX_TRANSCRIPT_CHARS || draft.b.text.length > MAX_TRANSCRIPT_CHARS;
  const isSample = isSampleInput(draft.a.text, draft.b.text);
  const demoBlocked = mode === "demo" && bothParsed && !isSample;
  const valid = bothParsed && !tooLong && !demoBlocked;

  const patch = (side: Side, p: Partial<DepositionDraft>) => {
    const key = side === "A" ? "a" : "b";
    onChange({ ...draft, [key]: { ...draft[key], ...p } });
  };

  const loadText = (side: Side, text: string) => {
    const key = side === "A" ? "a" : "b";
    const cap = readCaption(parseTranscript(text, side).header);
    const current = draft[key];
    onChange({
      ...draft,
      [key]: {
        text,
        witness: current.witness || cap.witness || "",
        date: current.date || cap.date || "",
      },
    });
  };

  const submit = () => {
    setAttempted(true);
    if (valid) onAnalyze();
  };

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pb-16 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pt-8 pb-6 sm:pt-10">
        <div className="max-w-2xl">
          <h1 className="font-serif text-[28px] font-semibold leading-[1.15] tracking-[-0.01em] text-ink sm:text-[32px]">
            Where did the story change?
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
            Paste two depositions from the same witness. You get every contradiction, cited to the exact question
            and answer, separated into direct and inferred, and ranked by how sure and how damaging it is.
          </p>
        </div>
        <Button variant="secondary" onClick={onLoadSample}>
          <BookOpenText aria-hidden className="size-4" />
          Load sample
        </Button>
      </div>

      {mode === "demo" ? (
        <div className="mb-5 flex items-start gap-2.5 rounded-md border border-inferential-rule bg-inferential-soft px-4 py-3 text-[13.5px] leading-relaxed text-ink-2">
          <Info aria-hidden className="mt-[2px] size-4 shrink-0 text-inferential" />
          <p>
            <b className="font-semibold text-ink">Demo mode.</b> No API key is configured, so the sample transcripts
            run on a recorded model response. Quote verification, classification rules and scoring still run live.
            Add <code className="rounded bg-surface px-1 font-mono text-[12px]">OPENAI_API_KEY</code> to{" "}
            <code className="rounded bg-surface px-1 font-mono text-[12px]">.env</code> to analyse your own transcripts.
          </p>
        </div>
      ) : null}

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <DepositionPanel
            side="A"
            heading="Earlier deposition"
            draft={draft.a}
            parsed={parsedA}
            error={errA}
            onChange={(p) => patch("A", p)}
            onLoadText={(t) => loadText("A", t)}
          />
          <DepositionPanel
            side="B"
            heading="Later deposition"
            draft={draft.b}
            parsed={parsedB}
            error={errB}
            onChange={(p) => patch("B", p)}
            onLoadText={(t) => loadText("B", t)}
          />
        </div>

        <div className="mt-4 rounded-md border border-rule bg-surface px-4 py-3.5">
          <Label htmlFor="key-entities" hint="Optional · comma separated">
            Key people and places
          </Label>
          <TextInput
            id="key-entities"
            value={draft.keyEntities}
            onChange={(e) => onChange({ ...draft, keyEntities: e.target.value })}
            placeholder="e.g. Daniel Cho, Hargrove Street warehouse"
            maxLength={1000}
            autoComplete="off"
          />
          <p className="mt-1.5 text-[12px] text-ink-3">
            Any finding that touches one of these is ranked high severity.
          </p>
        </div>

        <div className="sticky bottom-0 z-10 -mx-4 mt-5 border-t border-rule bg-paper/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-paper/80 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            <p aria-live="polite" className="mr-auto text-[13px] text-ink-3">
              {demoBlocked ? (
                <span className="text-warn">
                  Demo mode can only analyse the sample. Load the sample, or add an API key for your own transcripts.
                </span>
              ) : bothParsed ? (
                <>
                  Ready: {parsedA.pairs.length} + {parsedB.pairs.length} Q/A pairs.
                  <span className="hidden sm:inline"> Usually takes 15 to 45 seconds.</span>
                </>
              ) : attempted ? (
                <span className="text-danger">Both transcripts need at least one Q/A pair.</span>
              ) : (
                "Both transcripts are required."
              )}
            </p>
            <span className="hidden items-center gap-1 text-[12px] text-ink-4 md:inline-flex">
              <Kbd>⌘</Kbd>
              <Kbd>Enter</Kbd>
            </span>
            <Button type="submit" variant="primary" size="lg" className="min-w-[160px]">
              Analyze
              <ArrowRight aria-hidden className="size-4" />
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
