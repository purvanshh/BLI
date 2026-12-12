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

  const captionA = useMemo(() => readCaption(parsedA.header), [parsedA.header]);
  const captionB = useMemo(() => readCaption(parsedB.header), [parsedB.header]);

  /**
   * Any new transcript text (typed, pasted or uploaded) fills empty
   * Witness and Date fields from its caption. A field that already
   * disagrees is left alone and flagged in the panel; the server uses the
   * caption either way.
   */
  const patch = (side: Side, p: Partial<DepositionDraft>) => {
    const key = side === "A" ? "a" : "b";
    const next = { ...draft[key], ...p };
    if (p.text !== undefined) {
      const cap = readCaption(parseTranscript(p.text, side).header);
      if (!next.witness.trim() && cap.witness) next.witness = cap.witness;
      if (!next.date.trim() && cap.date) next.date = cap.date;
    }
    onChange({ ...draft, [key]: next });
  };

  const submit = () => {
    setAttempted(true);
    if (valid) onAnalyze();
  };

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pb-16 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-10 pb-8 sm:pt-14">
        <div className="max-w-[680px]">
          <h1 className="enter-rise font-serif text-[30px] font-semibold leading-[1.1] tracking-[-0.015em] text-ink sm:text-[40px]">
            Deposition contradiction review for trial lawyers
          </h1>
          <p className="enter-rise enter-rise-1 mt-4 max-w-[60ch] text-[16px] leading-relaxed text-ink-2">
            Paste two transcripts from one witness. Each changed answer comes back cited to its question number,
            sorted into direct or inferred, with a confidence score you can trace rule by rule.
          </p>
          <p className="enter-rise enter-rise-2 mt-3 text-[13.5px] text-ink-3">
            Plain Q:/A: text, up to 60,000 characters a transcript. Every quote is checked word for word.
          </p>
        </div>
        <Button variant="secondary" onClick={onLoadSample} className="enter-rise enter-rise-3">
          <BookOpenText aria-hidden className="size-4" />
          Load the sample case
        </Button>
      </div>

      {mode === "demo" ? (
        <div className="mb-5 flex items-start gap-2.5 rounded-md border border-rule bg-surface px-4 py-3 text-[14px] leading-relaxed text-ink-2">
          <Info aria-hidden className="mt-[3px] size-4 shrink-0 text-inferential" />
          <p>
            <b className="font-semibold text-ink">Demo mode.</b> No API key is configured, so the sample transcripts
            run on a recorded model response. Quote verification, classification rules and scoring still run live.
            Add <code className="rounded bg-surface px-1 font-mono text-[13px]">OPENAI_API_KEY</code> to{" "}
            <code className="rounded bg-surface px-1 font-mono text-[13px]">.env</code> to analyse your own transcripts.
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
            caption={captionA}
            onChange={(p) => patch("A", p)}
            onLoadText={(t) => patch("A", { text: t })}
          />
          <DepositionPanel
            side="B"
            heading="Later deposition"
            draft={draft.b}
            parsed={parsedB}
            error={errB}
            caption={captionB}
            onChange={(p) => patch("B", p)}
            onLoadText={(t) => patch("B", { text: t })}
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
          <p className="mt-1.5 text-[13px] text-ink-3">
            Any finding that touches one of these is ranked high severity.
          </p>
        </div>

        <div className="sticky bottom-0 z-10 -mx-4 mt-6 border-t border-rule bg-paper px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0">
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            <p aria-live="polite" className="mr-auto text-[13px] text-ink-3">
              {demoBlocked ? (
                <span className="text-warn">
                  Demo mode compares only the sample case. Load it, or add an API key to compare your own transcripts.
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
            <span className="hidden items-center gap-1 text-[13px] text-ink-4 md:inline-flex">
              <Kbd>⌘</Kbd>
              <Kbd>Enter</Kbd>
            </span>
            <Button type="submit" variant="primary" size="lg" className="w-full sm:w-auto sm:min-w-[200px]">
              Compare depositions
              <ArrowRight aria-hidden className="size-4" />
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
