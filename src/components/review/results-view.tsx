"use client";

import { clsx } from "clsx";
import { AlertTriangle, Check, ClipboardCopy, Download, FileSearch, Printer, TrendingUp, TrendingDown } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { depositionLabel } from "@/lib/domain/labels";
import type { AnalysisResult, Finding, Severity } from "@/lib/domain/types";
import { auditDismissals, buildMemo } from "@/lib/memo";
import { DismissedSection } from "./dismissed-section";
import { FindingCard } from "./finding-card";
import { TYPE_STYLES } from "./labels";
import { TranscriptPanel } from "./transcript-panel";


type TypeFilter = "all" | Finding["type"];
type SortKey = "severity" | "confidence" | "transcript";
type MobileTab = "findings" | "A" | "B";

const SEV_RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-[5px] border border-rule-strong bg-surface p-[2px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "h-8 rounded-[3px] px-3 text-[13.5px] font-medium transition-colors max-sm:h-10",
            value === o.value ? "bg-ink text-white" : "text-ink-2 hover:bg-surface-sunk hover:text-ink",
          )}
        >
          {o.label}
          {o.count !== undefined ? <span className={clsx("ml-1 tabular-nums", value === o.value ? "text-white/70" : "text-ink-4")}>{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function ResultsView({
  result,
  onNotify,
}: {
  result: AnalysisResult;
  onNotify: (message: string) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sevFilter, setSevFilter] = useState<Set<Severity>>(() => new Set(["high", "medium", "low"]));
  const [sort, setSort] = useState<SortKey>("severity");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<MobileTab>("findings");
  const [dismissedOpen, setDismissedOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const cardRefs = useRef(new Map<string, HTMLElement>());

  // Witness and dates as the server resolved them from the transcripts.
  const kase = result.case;
  const dates = { a: kase.a.date, b: kase.b.date };
  const labelA = depositionLabel("A", kase.a.date);
  const labelB = depositionLabel("B", kase.b.date);
  const witness = kase.witness;

  const counts = useMemo(() => {
    const c = { direct: 0, inferential: 0, high: 0, medium: 0, low: 0 };
    for (const f of result.findings) {
      c[f.type]++;
      c[f.severity]++;
    }
    return c;
  }, [result.findings]);

  const visible = useMemo(() => {
    const list = result.findings.filter(
      (f) => (typeFilter === "all" || f.type === typeFilter) && sevFilter.has(f.severity),
    );
    if (sort === "confidence") return [...list].sort((x, y) => y.confidence - x.confidence || SEV_RANK[y.severity] - SEV_RANK[x.severity]);
    if (sort === "transcript") return [...list].sort((x, y) => x.a.number - y.a.number || x.b.number - y.b.number);
    return list; // Server order: severity, then confidence.
  }, [result.findings, typeFilter, sevFilter, sort]);

  // A filtered-out selection is no longer selected.
  const selected = visible.find((f) => f.id === selectedId) ?? null;

  const select = useCallback((f: Finding | null, opts: { scrollCard?: boolean } = {}) => {
    setSelectedId(f?.id ?? null);
    setTick((t) => t + 1);
    if (f && opts.scrollCard) {
      requestAnimationFrame(() => {
        cardRefs.current.get(f.id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        cardRefs.current.get(f.id)?.focus({ preventScroll: true });
      });
    }
  }, []);

  // J / K to move between findings, Esc to clear.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector("[data-radix-popper-content-wrapper]")) return;
      const key = e.key.toLowerCase();
      if (key !== "j" && key !== "k" && key !== "escape") return;
      if (key === "escape") {
        select(null);
        return;
      }
      if (visible.length === 0) return;
      e.preventDefault();
      const idx = selected ? visible.findIndex((f) => f.id === selected.id) : -1;
      const next =
        key === "j" ? Math.min(visible.length - 1, idx + 1) : idx === -1 ? 0 : Math.max(0, idx - 1);
      select(visible[next], { scrollCard: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, selected, select]);

  const memoContext = { witness, a: { date: kase.a.date }, b: { date: kase.b.date } };

  const copyMemo = async () => {
    const memo = buildMemo(result, memoContext);
    try {
      await navigator.clipboard.writeText(memo);
      setCopied(true);
      onNotify("Memo copied to clipboard as Markdown.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      downloadMemo();
      onNotify("Clipboard unavailable, so the memo was downloaded instead.");
    }
  };

  const downloadMemo = () => {
    const memo = buildMemo(result, memoContext);
    const blob = new Blob([memo], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (witness || "deposition").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    a.href = url;
    a.download = `${slug}-cross-exam-memo.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const print = () => {
    setDismissedOpen(true);
    requestAnimationFrame(() => window.print());
  };

  const toggleSev = (s: Severity) =>
    setSevFilter((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next.size === 0 ? new Set([s]) : next;
    });

  const drift = result.hedgeDrift;
  const transcriptA = (
    <TranscriptPanel
      transcript={result.transcripts.a}
      title={labelA}
      subtitle={`Deposition A${kase.a.witness ? ` · ${kase.a.witness}` : ""}`}
      findings={result.findings}
      selected={selected}
      selectionTick={tick}
      onPickFinding={(f) => {
        setTypeFilter("all");
        setSevFilter(new Set(["high", "medium", "low"]));
        select(f, { scrollCard: true });
      }}
      className="h-full"
    />
  );
  const transcriptB = (
    <TranscriptPanel
      transcript={result.transcripts.b}
      title={labelB}
      subtitle={`Deposition B${kase.b.witness ? ` · ${kase.b.witness}` : ""}`}
      findings={result.findings}
      selected={selected}
      selectionTick={tick}
      onPickFinding={(f) => {
        setTypeFilter("all");
        setSevFilter(new Set(["high", "medium", "low"]));
        select(f, { scrollCard: true });
      }}
      className="h-full"
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col print:block">
      {/* Case strip */}
      <div className="border-b border-rule bg-surface">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <h1 className="font-serif text-[22px] font-semibold leading-tight text-ink sm:text-[24px]">
              {witness || "Witness"}
              <span className="font-normal text-ink-3">: <span className="whitespace-nowrap">{labelA}</span> vs <span className="whitespace-nowrap">{labelB}</span></span>
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-ink-2">
              <span>
                <b className={clsx("font-semibold", TYPE_STYLES.direct.text)}>{counts.direct} direct</b>
                <span className="text-ink-4"> · </span>
                <b className={clsx("font-semibold", TYPE_STYLES.inferential.text)}>{counts.inferential} inferred</b>
                <span className="text-ink-4"> · </span>
                <span className="text-dismissed">{auditDismissals(result).length} dismissed</span>
              </span>
              {drift.note ? (
                <span className="inline-flex items-start gap-1.5 text-ink-2">
                  <span className="hidden text-ink-4 sm:inline">|</span>
                  {drift.direction === "up" ? (
                    <TrendingUp aria-hidden className="mt-[3px] size-3.5 shrink-0 text-warn" />
                  ) : (
                    <TrendingDown aria-hidden className="mt-[3px] size-3.5 shrink-0 text-warn" />
                  )}
                  <span>
                    <span className="font-medium text-ink">Hedging {drift.direction === "up" ? "up" : "down"}:</span>{" "}
                    {drift.a.hedges} hedges in {labelA} → {drift.b.hedges} in {labelB}
                    <span className="hidden text-ink-3 xl:inline"> ({drift.a.perAnswer} → {drift.b.perAnswer} per answer)</span>
                  </span>
                </span>
              ) : null}
            </p>
            {result.keyEntities.entered.length + result.keyEntities.detected.length > 0 ? (
              <p className="mt-1 text-[13.5px] text-ink-3">
                Key people and places:{" "}
                <span className="text-ink-2">
                  {[...result.keyEntities.entered, ...result.keyEntities.detected].join(", ")}
                </span>
                {result.keyEntities.detected.length > 0 ? (
                  <span> ({result.keyEntities.entered.length ? "plus names" : "names"} asked about in both depositions)</span>
                ) : null}
              </p>
            ) : null}
            {kase.notes.length > 0 ? (
              <div role="note" className="mt-2 flex max-w-[900px] items-start gap-2 rounded-[5px] border border-inferential-rule bg-inferential-soft px-3 py-2 text-[13.5px] leading-snug text-ink-2">
                <AlertTriangle aria-hidden className="mt-[2px] size-3.5 shrink-0 text-inferential" />
                <ul className="space-y-0.5">
                  {kase.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={copyMemo}>
              {copied ? <Check aria-hidden className="size-3.5 text-ok" /> : <ClipboardCopy aria-hidden className="size-3.5" />}
              {copied ? "Copied" : "Copy the memo"}
            </Button>
            <Button size="sm" onClick={downloadMemo}>
              <Download aria-hidden className="size-3.5" />
              Download .md
            </Button>
            <Button size="sm" onClick={print}>
              <Printer aria-hidden className="size-3.5" />
              Print the memo
            </Button>
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="no-print border-b border-rule bg-paper">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
          <Segmented<TypeFilter>
            label="Filter by type"
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { value: "all", label: "All", count: result.findings.length },
              { value: "direct", label: "Direct", count: counts.direct },
              { value: "inferential", label: "Inferred", count: counts.inferential },
            ]}
          />
          <div role="group" aria-label="Filter by severity" className="inline-flex items-center gap-1">
            <span className="mr-1 text-[13px] text-ink-3">Severity</span>
            {(["high", "medium", "low"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={sevFilter.has(s)}
                onClick={() => toggleSev(s)}
                className={clsx(
                  "h-9 rounded-[4px] border px-2.5 text-[13.5px] font-medium capitalize transition-colors max-sm:h-11",
                  sevFilter.has(s) ? "border-ink-3 bg-surface text-ink" : "border-rule text-ink-4 line-through hover:text-ink-3",
                )}
              >
                {s} <span className="tabular-nums text-ink-4">{counts[s]}</span>
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-2 text-[13px] text-ink-3">
            Sort
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="h-9 rounded-[4px] border border-rule-strong bg-surface px-2 text-[13.5px] text-ink focus:border-focus focus:outline-none max-sm:h-11"
            >
              <option value="severity">Severity, then confidence</option>
              <option value="confidence">Confidence</option>
              <option value="transcript">Transcript order</option>
            </select>
          </label>
          <span className="ml-auto hidden items-center gap-1.5 text-[13px] text-ink-3 md:inline-flex">
            <Kbd>J</Kbd>
            <Kbd>K</Kbd> to move between findings · click a finding to show both answers
          </span>
        </div>
      </div>

      {/* Mobile tabs */}
      <div className="no-print border-b border-rule bg-surface lg:hidden">
        <div role="tablist" aria-label="Results panels" className="flex px-2">
          {(
            [
              ["findings", `Findings (${result.findings.length})`],
              ["A", labelA],
              ["B", labelB],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={clsx(
                "relative h-12 flex-1 truncate px-2 text-[14px] font-medium",
                tab === key ? "text-ink" : "text-ink-3",
              )}
            >
              {label}
              {tab === key ? <span className="absolute inset-x-3 bottom-0 h-[2px] bg-ink" /> : null}
            </button>
          ))}
        </div>
      </div>

      {/* Three columns on desktop, tabs on narrow screens */}
      <div className="mx-auto grid min-h-0 w-full max-w-[1680px] flex-1 gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_minmax(0,1fr)] print:block print:p-0">
        <div className={clsx("no-print min-h-0 lg:block", tab === "A" ? "block h-[75dvh] lg:h-auto" : "hidden")}>{transcriptA}</div>

        <section
          aria-label="Findings"
          className={clsx("scroll-quiet min-h-0 lg:block lg:overflow-y-auto lg:pr-1 print-flat print:!block", tab === "findings" ? "block" : "hidden")}
        >
          <div className="print-only mb-4">
            <p className="text-[13px] text-ink-3">Cross-examination memo</p>
          </div>
          {visible.length > 0 ? (
            <ol className="space-y-3">
              {visible.map((f) => (
                <li key={f.id}>
                  <FindingCard
                    ref={(el) => {
                      if (el) cardRefs.current.set(f.id, el);
                      else cardRefs.current.delete(f.id);
                    }}
                    finding={f}
                    index={result.findings.indexOf(f)}
                    dates={dates}
                    selected={selected?.id === f.id}
                    onSelect={() => select(selected?.id === f.id ? null : f)}
                    onJump={(side) => {
                      select(f);
                      setTab(side);
                    }}
                  />
                </li>
              ))}
            </ol>
          ) : result.findings.length === 0 ? (
            <div className="rounded-md border border-rule bg-surface px-6 py-10 text-center">
              <FileSearch aria-hidden className="mx-auto size-7 text-ink-4" strokeWidth={1.5} />
              <h2 className="mt-3 font-serif text-[19px] font-semibold text-ink">No contradictions found</h2>
              <p className="mx-auto mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-ink-2">
                {result.meta.candidates} candidate pair{result.meta.candidates === 1 ? " was" : "s were"} reviewed.{" "}
                {result.dismissed.length > 0
                  ? `All ${result.dismissed.length} were dismissed by the rules; the reasons are listed below.`
                  : "None of the answers conflict between the two sessions."}
              </p>
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-rule-strong px-6 py-8 text-center text-[13.5px] text-ink-2">
              No findings match these filters.{" "}
              <button
                type="button"
                className="font-medium text-accent underline underline-offset-2"
                onClick={() => {
                  setTypeFilter("all");
                  setSevFilter(new Set(["high", "medium", "low"]));
                }}
              >
                Clear filters
              </button>
            </div>
          )}

          <div className="mt-4">
            <DismissedSection
              dismissed={result.dismissed}
              dates={dates}
              open={dismissedOpen || result.findings.length === 0}
              onToggle={setDismissedOpen}
              setAside={result.meta.setAside ?? 0}
              accounting={result.meta.accounting}
            />
          </div>

          <p className="mt-4 pb-2 text-[13px] leading-relaxed text-ink-3">
            {result.meta.mode === "demo" ? "Demo: recorded model response" : `Model ${result.meta.model}`} ·{" "}
            {result.meta.candidates} candidates · {(result.meta.latencyMs / 1000).toFixed(1)}s
            {result.meta.llmAttempts > 1 ? ` · ${result.meta.llmAttempts} attempts` : ""} · Every quote verified against
            the transcript; confidence and severity computed by rule.
          </p>
        </section>

        <div className={clsx("no-print min-h-0 lg:block", tab === "B" ? "block h-[75dvh] lg:h-auto" : "hidden")}>{transcriptB}</div>
      </div>
    </div>
  );
}
