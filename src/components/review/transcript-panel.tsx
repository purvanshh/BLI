"use client";

import { clsx } from "clsx";
import { useEffect, useRef } from "react";
import type { Finding, ParsedTranscript } from "@/lib/domain/types";
import { TYPE_STYLES } from "./labels";

export interface TranscriptPanelProps {
  transcript: ParsedTranscript;
  title: string;
  subtitle: string;
  findings: Finding[];
  selected: Finding | null;
  /** Increments on every selection so re-clicking a card re-scrolls. */
  selectionTick: number;
  onPickFinding: (finding: Finding) => void;
  className?: string;
}

function renderAnswer(answer: string, span: { start: number; end: number } | null, pulseKey: number) {
  if (!span || span.start >= span.end) return answer;
  return (
    <>
      {answer.slice(0, span.start)}
      <mark key={pulseKey} className="quote-mark" data-pulse="true">
        {answer.slice(span.start, span.end)}
      </mark>
      {answer.slice(span.end)}
    </>
  );
}

export function TranscriptPanel({
  transcript,
  title,
  subtitle,
  findings,
  selected,
  selectionTick,
  onPickFinding,
  className,
}: TranscriptPanelProps) {
  const side = transcript.side;
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedCitation = selected ? (side === "A" ? selected.a : selected.b) : null;

  // Which findings touch each Q/A, for the margin markers.
  const byQa = new Map<string, Finding[]>();
  for (const f of findings) {
    const ids = new Set([side === "A" ? f.a.qaId : f.b.qaId, ...f.support.map((x) => (side === "A" ? x.a.qaId : x.b.qaId))]);
    for (const id of ids) byQa.set(id, [...(byQa.get(id) ?? []), f]);
  }

  useEffect(() => {
    if (!selectedCitation) return;
    const container = scrollRef.current;
    const el = container?.querySelector<HTMLElement>(`[data-qa-id="${selectedCitation.qaId}"]`);
    if (!container || !el) return;
    const top = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [selectedCitation, selectionTick]);

  return (
    <section
      aria-label={`${title} transcript`}
      className={clsx("flex min-h-0 flex-col rounded-md border border-rule bg-surface", className)}
    >
      <header className="flex items-baseline justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate font-serif text-[15px] font-semibold text-ink">{title}</h2>
          <p className="truncate text-[13px] text-ink-3">{subtitle}</p>
        </div>
        <span className="shrink-0 font-mono text-[13px] text-ink-3">{transcript.pairs.length} Q/A</span>
      </header>
      <div ref={scrollRef} className="scroll-quiet relative min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <ol className="space-y-1">
          {transcript.pairs.map((p) => {
            const linked = byQa.get(p.id) ?? [];
            const isSelected = selectedCitation?.qaId === p.id;
            return (
              <li
                key={p.id}
                data-qa-id={p.id}
                className={clsx(
                  "relative -mx-2 rounded-[4px] px-2 py-2 transition-colors duration-200",
                  isSelected ? "bg-surface-sunk" : linked.length ? "hover:bg-surface-sunk/60" : "",
                )}
              >
                <div className="grid grid-cols-[38px_1fr] gap-x-1 text-[14px] leading-[1.55]">
                  <span className="pt-[1px] font-mono text-[13px] text-ink-3">Q{p.number}</span>
                  <p className="text-ink-2">{p.question}</p>
                  <span className="pt-[1px] font-mono text-[13px] text-ink-3">A</span>
                  <p className="font-serif text-[15.5px] text-ink">
                    {renderAnswer(p.answer, isSelected ? selectedCitation!.span : null, selectionTick)}
                  </p>
                </div>
                {linked.length > 0 ? (
                  <div className="mt-1 flex flex-wrap gap-x-4 pl-[42px]">
                    {linked.map((f) => {
                      const s = TYPE_STYLES[f.type];
                      const active = selected?.id === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onPickFinding(f)}
                          className={clsx(
                            "inline-flex min-h-8 items-center gap-1.5 text-[13px] font-medium transition-colors max-sm:min-h-11",
                            active ? s.text : "text-ink-3 hover:text-ink",
                          )}
                          aria-pressed={active}
                          aria-label={`Show the ${s.short.toLowerCase()} finding that cites Q${p.number}`}
                        >
                          <s.Icon aria-hidden className={clsx("size-3.5", s.text)} strokeWidth={2.25} />
                          <span className="link-draw">{s.short} finding</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
