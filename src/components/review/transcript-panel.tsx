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
    const id = side === "A" ? f.a.qaId : f.b.qaId;
    byQa.set(id, [...(byQa.get(id) ?? []), f]);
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
          <p className="truncate text-[12px] text-ink-3">{subtitle}</p>
        </div>
        <span className="shrink-0 font-mono text-[11px] text-ink-3">{transcript.pairs.length} Q/A</span>
      </header>
      <div ref={scrollRef} className="scroll-quiet relative min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <ol className="space-y-1">
          {transcript.pairs.map((p) => {
            const linked = byQa.get(p.id) ?? [];
            const isSelected = selectedCitation?.qaId === p.id;
            const top = linked[0];
            return (
              <li
                key={p.id}
                data-qa-id={p.id}
                className={clsx(
                  "relative -mx-2 rounded-[4px] px-2 py-2 transition-colors duration-200",
                  isSelected ? "bg-surface-sunk" : linked.length ? "hover:bg-surface-sunk/60" : "",
                )}
              >
                <div className="grid grid-cols-[34px_1fr] gap-x-1 text-[13.5px] leading-[1.55]">
                  <span className="pt-[1px] font-mono text-[11px] text-ink-3">Q{p.number}</span>
                  <p className="text-ink-2">{p.question}</p>
                  <span className="pt-[1px] font-mono text-[11px] text-ink-3">A</span>
                  <p className="font-serif text-[14.5px] text-ink">
                    {renderAnswer(p.answer, isSelected ? selectedCitation!.span : null, selectionTick)}
                  </p>
                </div>
                {linked.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 pl-[38px]">
                    {linked.map((f) => {
                      const s = TYPE_STYLES[f.type];
                      const active = selected?.id === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onPickFinding(f)}
                          className={clsx(
                            "inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-[1px] text-[11px] font-medium transition-colors",
                            active ? clsx(s.soft, s.rule, s.text) : "border-rule text-ink-3 hover:border-rule-strong hover:text-ink-2",
                          )}
                          aria-label={`Open finding: ${s.short} contradiction involving Q${p.number}`}
                        >
                          <s.Icon aria-hidden className="size-3" strokeWidth={2.25} />
                          {s.short}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {top && !isSelected ? (
                  <span aria-hidden className={clsx("absolute left-0 top-3 h-3 w-[2px] rounded-full", TYPE_STYLES[top.type].bar)} />
                ) : null}
                {isSelected ? (
                  <span aria-hidden className={clsx("absolute inset-y-1 left-0 w-[2px] rounded-full", selected ? TYPE_STYLES[selected.type].bar : "")} />
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
