"use client";

import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";
import { citationLabel } from "@/lib/domain/labels";
import type { Dismissed } from "@/lib/domain/types";
import { DismissedLabel } from "./labels";
import type { DepositionDates } from "./finding-card";

function cite(d: Dismissed, side: "A" | "B", dates: DepositionDates) {
  const c = side === "A" ? d.a : d.b;
  if (!c.number) return `${c.qaId} (not found)`;
  return citationLabel(side, side === "A" ? dates.a : dates.b, c.number);
}

function Row({ d, dates }: { d: Dismissed; dates: DepositionDates }) {
  const unverified = d.reason === "quote_not_found" || d.reason === "invalid_pair";
  return (
    <li className="border-t border-rule px-4 py-3 first:border-t-0 print-avoid-break">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <DismissedLabel>{d.reasonLabel}</DismissedLabel>
        <span className="font-mono text-[11px] text-ink-3">
          {cite(d, "A", dates)} / {cite(d, "B", dates)}
        </span>
      </div>
      <div className="mt-1.5 grid gap-1 text-[13px] sm:grid-cols-2 sm:gap-4">
        <p className={clsx("font-serif text-ink-2", unverified && d.a.matchRatio < 0.9 && "line-through decoration-ink-4")}>“{d.a.quote}”</p>
        <p className={clsx("font-serif text-ink-2", unverified && d.b.matchRatio < 0.9 && "line-through decoration-ink-4")}>“{d.b.quote}”</p>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-snug text-ink-3">{d.detail}</p>
    </li>
  );
}

/**
 * Dismissed candidates: closed by default and out of the lawyer's way,
 * but never deleted. Everything the tool threw away stays auditable.
 */
export function DismissedSection({
  dismissed,
  dates,
  open,
  onToggle,
}: {
  dismissed: Dismissed[];
  dates: DepositionDates;
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  if (dismissed.length === 0) return null;
  const ruledOut = dismissed.filter((d) => d.reason !== "quote_not_found" && d.reason !== "invalid_pair");
  const rejected = dismissed.filter((d) => d.reason === "quote_not_found" || d.reason === "invalid_pair");
  return (
    <details
      open={open}
      onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}
      className="group rounded-md border border-dismissed-rule bg-surface print-flat"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[13.5px] text-ink-2 select-none hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 text-ink-3 transition-transform duration-150 group-open:rotate-90" />
        <span className="font-semibold text-ink">Dismissed ({dismissed.length})</span>
        <span className="text-ink-3">Candidates the rules ruled out. Kept for audit.</span>
      </summary>
      <div className="border-t border-dismissed-rule">
        {ruledOut.length > 0 ? (
          <div>
            <h3 className="bg-dismissed-soft px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-dismissed">
              Not contradictions ({ruledOut.length})
            </h3>
            <ul>
              {ruledOut.map((d) => (
                <Row key={d.id} d={d} dates={dates} />
              ))}
            </ul>
          </div>
        ) : null}
        {rejected.length > 0 ? (
          <div className="border-t border-dismissed-rule">
            <h3 className="bg-dismissed-soft px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-dismissed">
              Rejected: quote not in transcript ({rejected.length})
            </h3>
            <ul>
              {rejected.map((d) => (
                <Row key={d.id} d={d} dates={dates} />
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}
