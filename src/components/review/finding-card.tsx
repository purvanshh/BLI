"use client";

import { clsx } from "clsx";
import { ArrowRightLeft, Scale } from "lucide-react";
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

function QuoteBlock({ citation, date, accent }: { citation: Citation; date: string; accent: string }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-3">
        <span className={clsx("inline-block h-[9px] w-[2px]", accent)} aria-hidden />
        {citationLabel(citation.side, date, citation.number)}
        {citation.correctedFrom ? (
          <span className="normal-case tracking-normal text-ink-4" title={`The model cited ${citation.correctedFrom}; the quote was found here.`}>
            (re-cited)
          </span>
        ) : null}
      </figcaption>
      <blockquote className="font-serif text-[15px] leading-[1.5] text-ink">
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
        "group relative cursor-pointer scroll-mt-28 rounded-md border bg-surface pl-5 pr-4 py-4 outline-none transition-[border-color,box-shadow,background-color] duration-150 print-avoid-break",
        "focus-visible:ring-2 focus-visible:ring-focus/50",
        selected
          ? clsx(style.rule, "shadow-[0_1px_0_rgba(27,26,23,0.04),0_6px_18px_-10px_rgba(27,26,23,0.25)]")
          : "border-rule hover:border-rule-strong",
      )}
    >
      <span
        aria-hidden
        className={clsx(
          "absolute inset-y-[-1px] left-[-1px] w-[3px] rounded-l-md transition-opacity",
          style.bar,
          selected ? "opacity-100" : "opacity-70",
        )}
      />

      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-mono text-[11px] text-ink-4">{String(index + 1).padStart(2, "0")}</span>
        <TypeLabel type={f.type} />
        <SeverityTag severity={f.severity} title={f.severityReason} />
        <span className="ml-auto">
          <WhyPopover finding={f} />
        </span>
      </header>

      <p className="mt-2.5 text-[14px] leading-relaxed text-ink-2">{f.explanation}</p>

      <div className="mt-3.5 grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:gap-4">
        <QuoteBlock citation={f.a} date={dates.a} accent={style.bar} />
        <ArrowRightLeft aria-hidden className="hidden size-3.5 self-center text-ink-4 sm:block" />
        <QuoteBlock citation={f.b} date={dates.b} accent={style.bar} />
      </div>

      {f.bridge ? (
        <div className={clsx("mt-3.5 rounded-[4px] border px-3 py-2 text-[13px] leading-snug", style.soft, style.rule)}>
          <span className={clsx("font-semibold", style.text)}>Bridging assumption. </span>
          <span className="text-ink-2">{f.bridge}</span>
        </div>
      ) : null}

      <footer className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
        <span>{f.severityReason}</span>
        {override ? (
          <span className="inline-flex items-center gap-1" title={override.detail}>
            <Scale aria-hidden className="size-3.5" />
            Model said {override.from === "inferential" ? "inferred" : override.from.replace("_", " ")}; rule reclassified: {override.detail.charAt(0).toLowerCase() + override.detail.slice(1)}
          </span>
        ) : null}
        {onJump ? (
          <span className="flex w-full gap-3 pt-1 lg:hidden">
            {(["A", "B"] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onJump(side);
                }}
                className="text-[12px] font-medium text-accent underline decoration-accent/30 underline-offset-2"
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
