/**
 * Steps 3-7: everything after the model has proposed candidates. Pure and
 * synchronous, so the golden test can run it on a recorded model response
 * and get exactly what the server would return.
 */
import type { Candidate } from "@/lib/domain/candidates";
import type {
  Citation,
  Dismissed,
  Finding,
  ParsedTranscript,
  QAPair,
  Severity,
} from "@/lib/domain/types";
import { DISMISSAL_LABELS, classify } from "./classify";
import { extractFeatures, parseKeyEntities } from "./features";
import { scoreConfidence, scoreSeverity } from "./score";
import { normalize } from "./text";
import { verifyQuote } from "./verify";

export interface EvaluateInput {
  a: ParsedTranscript;
  b: ParsedTranscript;
  keyEntities: string;
}

export interface EvaluateOutput {
  findings: Finding[];
  dismissed: Dismissed[];
}

const SEVERITY_RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

/** Model output is untrusted; bound how much verification work it can request. */
export const MAX_CANDIDATES = 80;

/** Put the Deposition A side first, whichever order the model used. */
function orient(c: Candidate): Candidate | null {
  const s1 = c.qa_id_1.trim().toUpperCase().charAt(0);
  const s2 = c.qa_id_2.trim().toUpperCase().charAt(0);
  if (s1 === "A" && s2 === "B") return c;
  if (s1 === "B" && s2 === "A")
    return { ...c, qa_id_1: c.qa_id_2, qa_id_2: c.qa_id_1, quote_1: c.quote_2, quote_2: c.quote_1 };
  return null;
}

function emptyCitation(qaId: string, quote: string, side: "A" | "B"): Citation {
  return { qaId, side, number: 0, quote, span: null, matchRatio: 0 };
}

export function evaluateCandidates(input: EvaluateInput, candidates: Candidate[]): EvaluateOutput {
  const keyEntities = parseKeyEntities(input.keyEntities);
  const findings: Omit<Finding, "id">[] = [];
  const dismissed: Omit<Dismissed, "id">[] = [];
  const seen = new Set<string>();

  for (const raw of candidates.slice(0, MAX_CANDIDATES)) {
    const base = {
      proposedType: raw.proposed_type,
      topic: raw.topic,
      explanation: raw.explanation.trim(),
    };

    const c = orient(raw);
    if (!c) {
      dismissed.push({
        ...base,
        reason: "invalid_pair",
        reasonLabel: DISMISSAL_LABELS.invalid_pair,
        detail: "Both quotes come from the same deposition. Only changes between the two sessions are compared.",
        a: emptyCitation(raw.qa_id_1, raw.quote_1, "A"),
        b: emptyCitation(raw.qa_id_2, raw.quote_2, "B"),
      });
      continue;
    }

    // Step 3: verify both quotes against the transcripts.
    const va = verifyQuote(c.quote_1, c.qa_id_1.trim().toUpperCase(), input.a.pairs);
    const vb = verifyQuote(c.quote_2, c.qa_id_2.trim().toUpperCase(), input.b.pairs);

    const key = `${va.citation.qaId}|${vb.citation.qaId}|${normalize(c.quote_1)}|${normalize(c.quote_2)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (!va.ok || !vb.ok) {
      const missing = [!va.ok ? `"${c.quote_1}"` : null, !vb.ok ? `"${c.quote_2}"` : null]
        .filter(Boolean)
        .join(" and ");
      dismissed.push({
        ...base,
        reason: "quote_not_found",
        reasonLabel: DISMISSAL_LABELS.quote_not_found,
        detail: `${missing} does not appear in the cited testimony. Rejected before scoring.`,
        a: va.citation,
        b: vb.citation,
      });
      continue;
    }

    const pairA = input.a.pairs.find((p) => p.id === va.citation.qaId) as QAPair;
    const pairB = input.b.pairs.find((p) => p.id === vb.citation.qaId) as QAPair;

    // Step 4: features from the verified quotes.
    const features = extractFeatures(va.citation.quote, vb.citation.quote, pairA, pairB, keyEntities);

    // Step 5: deterministic reclassification.
    const cls = classify({ proposed: c.proposed_type, topic: c.topic, bridge: c.bridge, features });
    if (cls.kind === "dismissed") {
      dismissed.push({
        ...base,
        reason: cls.reason,
        reasonLabel: DISMISSAL_LABELS[cls.reason],
        detail: cls.detail,
        a: va.citation,
        b: vb.citation,
      });
      continue;
    }

    // Step 6: score.
    const conf = scoreConfidence({
      type: cls.type,
      matchRatioA: va.citation.matchRatio,
      matchRatioB: vb.citation.matchRatio,
      features,
    });
    const sev = scoreSeverity({
      topic: c.topic,
      features,
      context: `${pairA.question} ${va.citation.quote} ${pairB.question} ${vb.citation.quote}`,
    });

    findings.push({
      type: cls.type,
      proposedType: c.proposed_type,
      topic: c.topic,
      severity: sev.severity,
      severityReason: sev.reason,
      confidence: conf.confidence,
      band: conf.band,
      factors: conf.factors,
      a: va.citation,
      b: vb.citation,
      bridge: cls.type === "inferential" ? c.bridge.trim() : null,
      explanation: base.explanation,
      overrides: cls.overrides,
      features,
    });
  }

  // Step 7: order for the lawyer - severity, then confidence, then direct first.
  findings.sort(
    (x, y) =>
      SEVERITY_RANK[y.severity] - SEVERITY_RANK[x.severity] ||
      y.confidence - x.confidence ||
      (x.type === y.type ? 0 : x.type === "direct" ? -1 : 1) ||
      x.a.number - y.a.number,
  );

  return {
    findings: findings.map((f, i) => ({ ...f, id: `F${i + 1}` })),
    dismissed: dismissed.map((d, i) => ({ ...d, id: `D${i + 1}` })),
  };
}
