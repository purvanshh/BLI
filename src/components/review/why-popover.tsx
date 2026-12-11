"use client";

import { clsx } from "clsx";
import { HelpCircle } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Finding } from "@/lib/domain/types";
import { BAND_LABEL } from "@/lib/memo";
import { ConfidenceText } from "./labels";

function signed(n: number) {
  if (n === 0) return "0";
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

/**
 * "Why 85?" - every factor that produced the confidence number, with its
 * points, so the lawyer (and opposing counsel) can audit it.
 */
export function WhyPopover({ finding }: { finding: Finding }) {
  const raw = finding.factors.reduce((s, f) => s + f.points, 0);
  const clamped = raw !== finding.confidence;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="group inline-flex items-center gap-1.5 rounded-[4px] border border-rule bg-surface px-2 py-[3px] text-[12.5px] transition-colors hover:border-rule-strong hover:bg-surface-sunk"
          aria-label={`Why confidence ${finding.confidence}? Show scoring factors`}
        >
          <ConfidenceText band={finding.band} confidence={finding.confidence} />
          <span className="inline-flex items-center gap-0.5 text-[12px] text-accent underline decoration-accent/30 underline-offset-2 group-hover:decoration-accent">
            Why {finding.confidence}?
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(360px,calc(100vw-24px))]" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-rule px-4 pt-3 pb-2.5">
          <div className="font-serif text-[15px] font-semibold text-ink">Why {finding.confidence}?</div>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-3">
            Confidence that this is a real contradiction, computed by fixed rules from the quotes. The model does not
            choose this number.
          </p>
        </div>
        <table className="w-full text-[12.5px]">
          <tbody>
            {finding.factors.map((f) => (
              <tr key={f.code} className="border-b border-rule/70 last:border-0 align-top">
                <td className="w-7 py-2 pl-4 font-mono text-[11px] text-ink-3">{f.code}</td>
                <td className="py-2 pr-2">
                  <div className={clsx("font-medium", f.points === 0 ? "text-ink-3" : "text-ink")}>{f.label}</div>
                  <div className="text-[11.5px] leading-snug text-ink-3">{f.detail}</div>
                </td>
                <td
                  className={clsx(
                    "w-12 py-2 pr-4 text-right font-mono tabular-nums",
                    f.points > 0 ? "text-ink" : f.points < 0 ? "text-direct" : "text-ink-4",
                  )}
                >
                  {signed(f.points)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center justify-between border-t border-rule-strong bg-surface-sunk/60 px-4 py-2.5 text-[12.5px]">
          <span className="text-ink-2">
            {clamped ? (
              <>
                Sum {raw}, clamped to 5–95
              </>
            ) : (
              "Total"
            )}
            <span className="text-ink-3"> · {BAND_LABEL[finding.band]}</span>
          </span>
          <span className="font-mono text-[14px] font-semibold tabular-nums text-ink">{finding.confidence}</span>
        </div>
        <div className="flex gap-2 px-4 py-2.5 text-[11.5px] leading-snug text-ink-3">
          <HelpCircle aria-hidden className="mt-[1px] size-3.5 shrink-0" />
          <span>
            Bands: 75+ Strong, 50–74 Moderate, under 50 Weak. Never 100: testimony is natural language. Weights are
            hand-set priors, open to calibration on labelled cases.
          </span>
        </div>
      </PopoverContent>
    </Popover>
  );
}
