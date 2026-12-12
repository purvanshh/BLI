/**
 * Steps 3-7: everything after the model has proposed candidates. Pure and
 * synchronous, so the golden test can run it on a recorded model response
 * and get exactly what the server would return.
 */
import type { Candidate, ProposedCandidate } from "@/lib/domain/candidates";
import type {
  Citation,
  Dismissed,
  Finding,
  ParsedTranscript,
  QAPair,
  Severity,
} from "@/lib/domain/types";
import { DISMISSAL_LABELS, classify } from "./classify";
import { detectKeyEntities, extractFeatures, parseKeyEntities } from "./features";
import { isRelated, scoreConfidence, scoreSeverity } from "./score";
import { normalize } from "./text";
import { matchQuote, verifyQuote } from "./verify";

export interface EvaluateInput {
  a: ParsedTranscript;
  b: ParsedTranscript;
  keyEntities: string;
}

export interface EvaluateOutput {
  findings: Finding[];
  dismissed: Dismissed[];
  /** Compatible pairs that were unrelated or a repeated answer: counted, not listed. */
  setAside: number;
  /** Key entities used for severity: the user's list plus names asked about in both depositions. */
  keyEntities: { entered: string[]; detected: string[] };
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

export function evaluateCandidates(input: EvaluateInput, candidates: ProposedCandidate[]): EvaluateOutput {
  const entered = parseKeyEntities(input.keyEntities);
  const detected = detectKeyEntities(input.a, input.b).filter(
    (d) => !entered.some((e) => e.toLowerCase().includes(d.toLowerCase()) || d.toLowerCase().includes(e.toLowerCase())),
  );
  const keyEntities = [...entered, ...detected];
  const findings: Omit<Finding, "id">[] = [];
  const dismissed: Omit<Dismissed, "id">[] = [];
  const seen = new Set<string>();
  let setAside = 0;

  for (const raw of candidates.slice(0, MAX_CANDIDATES)) {
    const base = {
      origin: raw.origin ?? ("model" as const),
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
      // A "compatible" pair with no conflicting statement on either side is
      // not a candidate at all: unrelated answers, or the same answer given
      // twice. Listing them would bury the real false positives.
      const restated = matchQuote(va.citation.quote, vb.citation.quote).ratio >= 0.8;
      if (cls.reason === "compatible" && (!isRelated(features) || restated)) {
        setAside++;
        continue;
      }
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
      origin: base.origin,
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
      bridge:
        cls.type === "inferential"
          ? cls.ruleBridge && (cls.overrides.some((o) => o.rule === "denial-vs-admission") || !c.bridge.trim())
            ? cls.ruleBridge
            : c.bridge.trim()
          : null,
      explanation: base.explanation,
      overrides: cls.overrides,
      features,
    });
  }

  // The same conflict quoted twice (same answers, the same claim on at
  // least one side) is one finding: keep the stronger copy, direct over
  // inferred, then the higher confidence.
  const overlaps = (x: Citation["span"], y: Citation["span"]) => !!x && !!y && x.start < y.end && y.start < x.end;
  const unique: typeof findings = [];
  const strength = (x: (typeof findings)[number]) => (x.type === "direct" ? 1000 : 0) + x.confidence;
  for (const f of [...findings].sort((x, y) => strength(y) - strength(x))) {
    const dup = unique.some(
      (u) =>
        u.a.qaId === f.a.qaId &&
        u.b.qaId === f.b.qaId &&
        (overlaps(u.a.span, f.a.span) || overlaps(u.b.span, f.b.span)),
    );
    if (!dup) unique.push(f);
  }
  findings.length = 0;
  findings.push(...unique);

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
    setAside,
    keyEntities: { entered, detected },
  };
}
