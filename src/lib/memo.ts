/**
 * Export: a cross-examination memo in Markdown. Plain enough to paste
 * into an email or a brief; every quote carries its citation.
 */
import { citationLabel, depositionLabel } from "@/lib/domain/labels";
import type { Accounting, AnalysisResult, Dismissed, Finding } from "@/lib/domain/types";

const SET_ASIDE = new Set<Dismissed["reason"]>(["different_questions", "repeated", "weak_support"]);
const REJECTED = new Set<Dismissed["reason"]>(["quote_not_found", "invalid_pair"]);

/** The dismissals a lawyer audits: judged false positives, not set-aside or rejected pairs. */
export function auditDismissals(result: Pick<AnalysisResult, "dismissed">): Dismissed[] {
  return result.dismissed.filter((d) => !SET_ASIDE.has(d.reason) && !REJECTED.has(d.reason));
}

export function groupDismissals(dismissed: Dismissed[]) {
  return {
    audit: dismissed.filter((d) => !SET_ASIDE.has(d.reason) && !REJECTED.has(d.reason)),
    setAside: dismissed.filter((d) => SET_ASIDE.has(d.reason)),
    rejected: dismissed.filter((d) => REJECTED.has(d.reason)),
  };
}

export interface MemoContext {
  witness: string;
  a: { date: string };
  b: { date: string };
}

export const TYPE_LABEL: Record<Finding["type"], string> = {
  direct: "Direct contradiction",
  inferential: "Inferred conflict",
};

export const SEVERITY_LABEL = { high: "High", medium: "Medium", low: "Low" } as const;
export const BAND_LABEL = { strong: "Strong", moderate: "Moderate", weak: "Weak" } as const;

function quoteLine(q: string): string {
  return q.replace(/\s+/g, " ").trim();
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

export function buildMemo(result: AnalysisResult, ctx: MemoContext, findings: Finding[] = result.findings): string {
  const labelA = depositionLabel("A", ctx.a.date);
  const labelB = depositionLabel("B", ctx.b.date);
  const direct = findings.filter((f) => f.type === "direct").length;
  const inferred = findings.filter((f) => f.type === "inferential").length;
  const lines: string[] = [];

  lines.push(`# Cross-examination memo${ctx.witness ? `: ${ctx.witness}` : ""}`);
  lines.push("");
  lines.push(`Comparing the deposition of ${labelA} with the deposition of ${labelB}.`);
  lines.push("");
  lines.push(
    `**Summary:** ${direct} direct contradiction${direct === 1 ? "" : "s"}, ${inferred} inferred conflict${inferred === 1 ? "" : "s"}, ${auditDismissals(result).length} candidate${auditDismissals(result).length === 1 ? "" : "s"} dismissed.`,
  );
  if (result.case.notes.length > 0) {
    lines.push("");
    for (const n of result.case.notes) lines.push(`**Check:** ${n}`);
  }
  if (result.hedgeDrift.note) {
    lines.push("");
    lines.push(`**Hedging:** ${result.hedgeDrift.note}`);
  }
  lines.push("");

  if (findings.length === 0) {
    lines.push("No contradictions found.");
  }

  findings.forEach((f, i) => {
    const citeA = citationLabel("A", ctx.a.date, f.a.number);
    const citeB = citationLabel("B", ctx.b.date, f.b.number);
    lines.push(`## ${i + 1}. ${TYPE_LABEL[f.type]}: ${SEVERITY_LABEL[f.severity]} severity`);
    lines.push("");
    lines.push(`Confidence: ${BAND_LABEL[f.band]} (${f.confidence}/100). ${f.severityReason}.`);
    lines.push("");
    lines.push(`> **${citeA}:** "${quoteLine(f.a.quote)}"`);
    lines.push(">");
    lines.push(`> **${citeB}:** "${quoteLine(f.b.quote)}"`);
    lines.push("");
    for (const s of f.support) {
      lines.push(
        `> Also: **${citationLabel("A", ctx.a.date, s.a.number)}:** "${quoteLine(s.a.quote)}" / **${citationLabel("B", ctx.b.date, s.b.number)}:** "${quoteLine(s.b.quote)}"`,
      );
    }
    if (f.support.length) lines.push("");
    if (f.explanation) lines.push(f.explanation);
    if (f.bridge) {
      lines.push("");
      lines.push(`*Bridging assumption:* ${f.bridge}`);
    }
    lines.push("");
    lines.push(
      `Score: ${f.factors
        .filter((x) => x.points !== 0)
        .map((x) => `${x.label} ${signed(x.points)}`)
        .join(", ")} = ${f.confidence}.`,
    );
    lines.push("");
  });

  if (result.dismissed.length > 0) {
    lines.push("## Appendix: dismissed candidates");
    lines.push("");
    for (const d of result.dismissed) {
      const cites =
        d.a.number && d.b.number
          ? `${citationLabel("A", ctx.a.date, d.a.number)} / ${citationLabel("B", ctx.b.date, d.b.number)}`
          : "uncited";
      lines.push(`- **${d.reasonLabel}** (${cites}): "${quoteLine(d.a.quote)}" vs "${quoteLine(d.b.quote)}". ${d.detail}`);
    }
    if (result.meta.accounting) lines.push(`- ${accountingLine(result.meta.accounting)}`);
    lines.push("");
  }

  lines.push("---");
  lines.push(
    `Generated ${new Date(result.meta.analyzedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}. Quotes verified against the transcripts; confidence computed by rule, not by the model.`,
  );
  return lines.join("\n");
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Where every candidate went, in one sentence. */
export function accountingLine(a: Accounting): string {
  const parts = [
    plural(a.findings, "finding", "findings"),
    a.supporting ? `${a.supporting} folded into a finding as supporting evidence` : null,
    plural(a.dismissed, "dismissed", "dismissed"),
    a.setAside ? `${a.setAside} set aside (listed under Dismissed)` : null,
    a.duplicates ? `${plural(a.duplicates, "duplicate", "duplicates")} merged` : null,
    a.unrelated ? `${a.unrelated} pairing${a.unrelated === 1 ? "" : "s"} of unrelated answers ignored` : null,
    a.overCap ? `${a.overCap} over the cap, ignored` : null,
  ].filter(Boolean);
  return `${plural(a.candidates, "candidate", "candidates")}: ${parts.join(", ")}.`;
}

