"use client";

import { clsx } from "clsx";
import { AlertTriangle, CheckCircle2, FileUp, X } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { Label, TextArea, TextInput } from "@/components/ui/field";
import { MAX_TRANSCRIPT_CHARS, type ParsedTranscript, type Side } from "@/lib/domain/types";

export interface DepositionDraft {
  witness: string;
  date: string;
  text: string;
}

export interface DepositionPanelProps {
  side: Side;
  heading: string;
  draft: DepositionDraft;
  parsed: ParsedTranscript;
  error: string | null;
  /** Witness and date read from the transcript's own caption, if any. */
  caption: { witness: string | null; date: string | null };
  onChange: (patch: Partial<DepositionDraft>) => void;
  /** Called with the text of an uploaded file so captions can be read. */
  onLoadText: (text: string) => void;
}

const ACCEPT = ".txt,text/plain";

function differs(field: string, caption: string | null): boolean {
  return Boolean(caption && field.trim() && field.trim().toLowerCase() !== caption.toLowerCase());
}

export function DepositionPanel({ side, heading, draft, parsed, error, caption, onChange, onLoadText }: DepositionPanelProps) {
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const readFile = async (file: File) => {
    setFileError(null);
    const isText = file.type === "text/plain" || file.type === "" || /\.txt$/i.test(file.name);
    if (!isText) {
      setFileError(`"${file.name}" is not a plain-text file. Export the transcript as .txt and try again.`);
      return;
    }
    if (file.size > MAX_TRANSCRIPT_CHARS * 4) {
      setFileError(`"${file.name}" is too large. Transcripts are limited to ${MAX_TRANSCRIPT_CHARS.toLocaleString()} characters.`);
      return;
    }
    try {
      const text = await file.text();
      if (text.includes("\u0000")) {
        setFileError(`"${file.name}" does not look like text. Export the transcript as .txt and try again.`);
        return;
      }
      onLoadText(text);
    } catch {
      setFileError(`"${file.name}" could not be read. Try again or paste the text instead.`);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void readFile(file);
  };

  const chars = draft.text.length;
  const over = chars > MAX_TRANSCRIPT_CHARS;
  const hasText = draft.text.trim().length > 0;
  const shownError = fileError ?? error;

  return (
    <section aria-labelledby={`${id}-h`} className="flex min-w-0 flex-col rounded-md border border-rule bg-surface">
      <header className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="flex items-baseline gap-2.5">
          <span className="font-mono text-[13px] text-ink-3">{side}</span>
          <h2 id={`${id}-h`} className="font-serif text-[16px] font-semibold text-ink">
            {heading}
          </h2>
        </div>
        <div className="flex items-center gap-1">
          {hasText ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onChange({ text: "" });
                setFileError(null);
              }}
              aria-label={`Clear ${heading} transcript`}
            >
              <X aria-hidden className="size-3.5" />
              Clear
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
            <FileUp aria-hidden className="size-3.5" />
            Upload .txt
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void readFile(file);
              e.target.value = "";
            }}
          />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 px-4 pt-3.5 sm:grid-cols-[1.4fr_1fr]">
        <div>
          <Label htmlFor={`${id}-w`}>Witness</Label>
          <TextInput
            id={`${id}-w`}
            value={draft.witness}
            onChange={(e) => onChange({ witness: e.target.value })}
            placeholder="Full name"
            maxLength={120}
            autoComplete="off"
          />
        </div>
        <div>
          <Label htmlFor={`${id}-d`}>Date taken</Label>
          <TextInput
            id={`${id}-d`}
            value={draft.date}
            onChange={(e) => onChange({ date: e.target.value })}
            placeholder="e.g. March 14, 2023"
            maxLength={60}
            autoComplete="off"
          />
        </div>
      </div>

      {differs(draft.witness, caption.witness) || differs(draft.date, caption.date) ? (
        <div role="note" className="mx-4 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[5px] border border-inferential-rule bg-inferential-soft px-3 py-2 text-[13.5px] text-ink-2">
          <span>
            The transcript says{" "}
            <b className="font-semibold text-ink">
              {[caption.witness, caption.date].filter(Boolean).join(", ")}
            </b>
            . The transcript is used for the memo.
          </span>
          <button
            type="button"
            onClick={() => onChange({ witness: caption.witness ?? draft.witness, date: caption.date ?? draft.date })}
            className="link-draw min-h-8 text-[13.5px] font-medium text-accent"
          >
            Use the transcript’s details
          </button>
        </div>
      ) : null}

      <div className="flex flex-1 flex-col px-4 pt-3 pb-3">
        <Label htmlFor={`${id}-t`} hint={<span className={clsx("tabular-nums", over && "font-medium text-danger")}>{chars.toLocaleString()} / {MAX_TRANSCRIPT_CHARS.toLocaleString()}</span>}>
          Transcript
        </Label>
        <div
          className="relative flex flex-1"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <TextArea
            id={`${id}-t`}
            value={draft.text}
            onChange={(e) => onChange({ text: e.target.value })}
            spellCheck={false}
            aria-invalid={Boolean(shownError) || over}
            aria-describedby={`${id}-s`}
            placeholder={"Paste plain-text testimony, or drop a .txt file here.\n\nQ: Where were you on the evening of November 3rd?\nA: I was at home all evening."}
            className="min-h-[300px] flex-1 resize-y font-mono text-[14px] leading-[1.65] lg:min-h-[380px]"
          />
          {dragging ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[5px] border-2 border-dashed border-focus bg-accent-soft/90 text-[13.5px] font-medium text-accent animate-fade-in">
              Drop the .txt file to load it
            </div>
          ) : null}
        </div>
      </div>

      <div id={`${id}-s`} aria-live="polite" className="min-h-[42px] border-t border-rule px-4 py-2.5 text-[13.5px]">
        {shownError ? (
          <p className="flex items-start gap-1.5 text-danger">
            <AlertTriangle aria-hidden className="mt-[1px] size-3.5 shrink-0" />
            {shownError}
          </p>
        ) : over ? (
          <p className="flex items-start gap-1.5 text-danger">
            <AlertTriangle aria-hidden className="mt-[1px] size-3.5 shrink-0" />
            Too long. Trim to the relevant section (under {MAX_TRANSCRIPT_CHARS.toLocaleString()} characters).
          </p>
        ) : !hasText ? (
          <p className="text-ink-3">Lines must begin with “Q:” and “A:”. Page:line court-reporter format is not supported yet.</p>
        ) : parsed.pairs.length === 0 ? (
          <p className="flex items-start gap-1.5 text-warn">
            <AlertTriangle aria-hidden className="mt-[1px] size-3.5 shrink-0" />
            No Q/A pairs found. Each question must start with “Q:” and each answer with “A:” on its own line.
          </p>
        ) : (
          <div className="space-y-0.5">
            <p className="flex items-center gap-1.5 text-ok">
              <CheckCircle2 aria-hidden className="size-3.5" />
              <span>
                <b className="font-semibold tabular-nums">{parsed.pairs.length}</b> Q/A pair{parsed.pairs.length === 1 ? "" : "s"} parsed
                <span className="text-ink-3"> · cited as {side}-Q1 to {side}-Q{parsed.pairs.at(-1)?.number}</span>
              </span>
            </p>
            {parsed.warnings.map((w) => (
              <p key={w} className="text-warn">
                {w}
              </p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
