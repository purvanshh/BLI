/**
 * Labels that carry meaning: contradiction type, severity, confidence.
 * Every one pairs colour with an icon and words - never colour alone.
 */
import { clsx } from "clsx";
import { CircleDashed, CircleSlash2, Spline } from "lucide-react";
import type { ConfidenceBand, Finding, Severity } from "@/lib/domain/types";
import { BAND_LABEL, SEVERITY_LABEL, TYPE_LABEL } from "@/lib/memo";

export const TYPE_STYLES = {
  direct: {
    text: "text-direct",
    soft: "bg-direct-soft",
    rule: "border-direct-rule",
    bar: "bg-direct",
    Icon: CircleSlash2,
    short: "Direct",
  },
  inferential: {
    text: "text-inferential",
    soft: "bg-inferential-soft",
    rule: "border-inferential-rule",
    bar: "bg-inferential",
    Icon: Spline,
    short: "Inferred",
  },
} as const;

export function TypeLabel({ type, size = "md" }: { type: Finding["type"]; size?: "sm" | "md" }) {
  const s = TYPE_STYLES[type];
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 font-semibold tracking-[0.01em]",
        s.text,
        size === "sm" ? "text-[12px]" : "text-[13px]",
      )}
    >
      <s.Icon aria-hidden className={size === "sm" ? "size-3.5" : "size-4"} strokeWidth={2.25} />
      {TYPE_LABEL[type]}
    </span>
  );
}

export function DismissedLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-dismissed">
      <CircleDashed aria-hidden className="size-3.5" strokeWidth={2.25} />
      {children}
    </span>
  );
}

const SEVERITY_BARS: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

export function SeverityTag({ severity, title }: { severity: Severity; title?: string }) {
  const n = SEVERITY_BARS[severity];
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-2" title={title}>
      <span aria-hidden className="inline-flex items-end gap-[2px]">
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            className={clsx("w-[3px] rounded-[1px]", i <= n ? "bg-ink" : "bg-rule-strong")}
            style={{ height: 4 + i * 3 }}
          />
        ))}
      </span>
      <span>
        <span className="font-semibold text-ink">{SEVERITY_LABEL[severity]}</span> severity
      </span>
    </span>
  );
}

export function bandClass(band: ConfidenceBand): string {
  return band === "strong" ? "text-ink" : band === "moderate" ? "text-ink-2" : "text-ink-3";
}

export function ConfidenceText({ band, confidence }: { band: ConfidenceBand; confidence: number }) {
  return (
    <span className={clsx("tabular-nums", bandClass(band))}>
      <span className="font-semibold">{BAND_LABEL[band]}</span>
      <span className="text-ink-3"> · </span>
      <span className="font-mono text-[12px]">{confidence}</span>
    </span>
  );
}
