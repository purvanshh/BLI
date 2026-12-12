"use client";

import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";
import { citationLabel } from "@/lib/domain/labels";
import type { Accounting, Dismissed } from "@/lib/domain/types";
import { accountingLine, groupDismissals } from "@/lib/memo";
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
        <span className="font-mono text-[13px] text-ink-3">
          {cite(d, "A", dates)} / {cite(d, "B", dates)}
        </span>
        {d.origin === "time-check" ? <span className="text-[13px] text-ink-3">Found by the time check</span> : null}
      </div>
      <div className="mt-1.5 grid gap-1 text-[15px] sm:grid-cols-2 sm:gap-4">
        <p className={clsx("font-serif text-ink-2", unverified && d.a.matchRatio < 0.9 && "line-through decoration-ink-4")}>“{d.a.quote}”</p>
        <p className={clsx("font-serif text-ink-2", unverified && d.b.matchRatio < 0.9 && "line-through decoration-ink-4")}>“{d.b.quote}”</p>
      </div>
      <p className="mt-1.5 text-[13.5px] leading-snug text-ink-3">{d.detail}</p>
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
  setAside = 0,
  accounting,
}: {
  dismissed: Dismissed[];
  accounting?: Accounting;
  /** Unrelated or repeated pairs the rules did not list. */
  setAside?: number;
  dates: DepositionDates;
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  const asideLine = accounting
    ? accountingLine(accounting)
    : setAside > 0
      ? `${setAside} more pair${setAside === 1 ? " was" : "s were"} set aside as unrelated or as the same answer repeated.`
      : null;
  if (dismissed.length === 0) {
    return asideLine ? <p className="px-1 text-[13.5px] text-ink-3">{asideLine}</p> : null;
  }
  const { audit: ruledOut, setAside: asideRows, rejected } = groupDismissals(dismissed);
  return (
    <details
      open={open}
      onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}
      className="group rounded-md border border-dismissed-rule bg-surface print-flat"
    >
      <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 px-4 py-3 text-[14px] text-ink-2 select-none hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 text-ink-3 transition-transform duration-150 group-open:rotate-90" />
        <h2 className="text-[14px] font-semibold text-ink">Dismissed ({dismissed.length})</h2>
        <span className="text-ink-3">Candidates the rules ruled out, kept for audit</span>
      </summary>
      <div className="border-t border-dismissed-rule">
        {ruledOut.length > 0 ? (
          <div>
            <h3 className="bg-dismissed-soft px-4 py-1.5 text-[13px] font-semibold text-dismissed">
              Not contradictions ({ruledOut.length})
            </h3>
            <ul>
              {ruledOut.map((d) => (
                <Row key={d.id} d={d} dates={dates} />
              ))}
            </ul>
          </div>
        ) : null}
        {asideRows.length > 0 ? (
          <div className="border-t border-dismissed-rule">
            <h3 className="bg-dismissed-soft px-4 py-1.5 text-[13px] font-semibold text-dismissed">
              Set aside: different questions, repeated answers, or not a conflict on their own ({asideRows.length})
            </h3>
            <ul>
              {asideRows.map((d) => (
                <Row key={d.id} d={d} dates={dates} />
              ))}
            </ul>
          </div>
        ) : null}
        {rejected.length > 0 ? (
          <div className="border-t border-dismissed-rule">
            <h3 className="bg-dismissed-soft px-4 py-1.5 text-[13px] font-semibold text-dismissed">
              Rejected: quote not in transcript ({rejected.length})
            </h3>
            <ul>
              {rejected.map((d) => (
                <Row key={d.id} d={d} dates={dates} />
              ))}
            </ul>
          </div>
        ) : null}
        {asideLine ? <p className="border-t border-dismissed-rule px-4 py-2.5 text-[13.5px] text-ink-3">{asideLine}</p> : null}
      </div>
    </details>
  );
}
