"use client";

import { clsx } from "clsx";
import { Scale } from "lucide-react";
import { forwardRef } from "react";
import { citationLabel } from "@/lib/domain/labels";
import type { Citation, Finding } from "@/lib/domain/types";
import { TYPE_LABEL } from "@/lib/memo";
import { SeverityTag, TYPE_STYLES, TypeLabel } from "./labels";
import { WhyPopover } from "./why-popover";

export interface DepositionDates {
  a: string;
  b: string;
}

function QuoteBlock({ citation, date }: { citation: Citation; date: string }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 font-mono text-[13px] text-ink-3">
        {citationLabel(citation.side, date, citation.number)}
        {citation.correctedFrom ? (
          <span className="ml-2 font-sans text-ink-4" title={`The model cited ${citation.correctedFrom}; the quote was found here.`}>
            re-cited
          </span>
        ) : null}
      </figcaption>
      <blockquote className="font-serif text-[16px] leading-[1.5] text-ink">
        “{citation.quote.replace(/^["“]|["”]$/g, "")}”
      </blockquote>
    </figure>
  );
}

export interface FindingCardProps {
  finding: Finding;
  index: number;
  dates: DepositionDates;
  selected: boolean;
  onSelect: () => void;
  /** Narrow screens: jump to a transcript tab. */
  onJump?: (side: "A" | "B") => void;
}

export const FindingCard = forwardRef<HTMLElement, FindingCardProps>(function FindingCard(
  { finding: f, index, dates, selected, onSelect, onJump },
  ref,
) {
  const style = TYPE_STYLES[f.type];
  const override = f.overrides.find((o) => o.from !== o.to);
  return (
    <article
      ref={ref}
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      aria-label={`Finding ${index + 1}: ${TYPE_LABEL[f.type]}, ${f.severity} severity, confidence ${f.confidence}. Show both answers in the transcripts.`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      data-finding-id={f.id}
      className={clsx(
        "card-lift relative cursor-pointer scroll-mt-28 rounded-md border bg-surface px-5 py-4 outline-none print-avoid-break",
        selected ? "border-ink/55 shadow-[0_8px_24px_-14px_rgba(27,26,23,0.35)]" : "border-rule",
      )}
    >
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <TypeLabel type={f.type} />
        <SeverityTag severity={f.severity} title={f.severityReason} />
        <span className="ml-auto">
          <WhyPopover finding={f} />
        </span>
      </header>

      <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{f.explanation}</p>

      <div className="mt-4 grid gap-4 border-t border-rule pt-4 sm:grid-cols-2 sm:gap-6">
        <QuoteBlock citation={f.a} date={dates.a} />
        <QuoteBlock citation={f.b} date={dates.b} />
      </div>

      {f.support.length > 0 ? (
        <div className="mt-4 border-t border-rule pt-3">
          <p className="text-[13px] font-medium text-ink-2">
            Also supported by {f.support.length === 1 ? "another answer pair" : `${f.support.length} more answer pairs`}
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {f.support.map((s) => (
              <li key={`${s.a.qaId}-${s.b.qaId}`} className="grid gap-x-6 gap-y-0.5 text-[14px] sm:grid-cols-2">
                <span className="min-w-0">
                  <span className="font-mono text-[13px] text-ink-3">{citationLabel(s.a.side, dates.a, s.a.number)}</span>{" "}
                  <span className="font-serif text-ink-2">“{s.a.quote}”</span>
                </span>
                <span className="min-w-0">
                  <span className="font-mono text-[13px] text-ink-3">{citationLabel(s.b.side, dates.b, s.b.number)}</span>{" "}
                  <span className="font-serif text-ink-2">“{s.b.quote}”</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {f.bridge ? (
        <p className="mt-4 text-[14px] leading-relaxed text-ink-2">
          <span className={clsx("font-semibold", style.text)}>Bridging assumption: </span>
          {f.bridge}
        </p>
      ) : null}

      <footer className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
        <span>{f.severityReason}</span>
        {f.origin === "time-check" ? <span>Found by the time check, not the model</span> : null}
        {override ? (
          <span className="inline-flex items-center gap-1" title={override.detail}>
            <Scale aria-hidden className="size-3.5" />
            Model said {override.from === "inferential" ? "inferred" : override.from.replace("_", " ")}; reclassified by rule:{" "}
            {override.detail.charAt(0).toLowerCase() + override.detail.slice(1)}
          </span>
        ) : null}
        {onJump ? (
          <span className="flex w-full gap-1 pt-1 lg:hidden">
            {(["A", "B"] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onJump(side);
                }}
                className="link-draw inline-flex min-h-11 items-center px-2 first:pl-0 text-[14px] font-medium text-accent"
              >
                Show {citationLabel(side, side === "A" ? dates.a : dates.b, side === "A" ? f.a.number : f.b.number)}
              </button>
            ))}
          </span>
        ) : null}
      </footer>
    </article>
  );
});
