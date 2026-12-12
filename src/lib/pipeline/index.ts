/**
 * Steps 3-7: everything after the model has proposed candidates. Pure and
 * synchronous, so the golden test can run it on a recorded model response
 * and get exactly what the server would return.
 */
import type { Candidate, ProposedCandidate } from "@/lib/domain/candidates";
import type {
  Accounting,
  Citation,
  Dismissed,
  Finding,
  SupportingPair,
  ParsedTranscript,
  QAPair,
  Severity,
} from "@/lib/domain/types";
import { DISMISSAL_LABELS, classify } from "./classify";
import { detectKeyEntities, extractFeatures, parseKeyEntities, topicWords } from "./features";
import { scoreConfidence, scoreSeverity, WEIGHTS } from "./score";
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
  accounting: Accounting;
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
  const findings: Omit<Finding, "id" | "support">[] = [];
  const dismissed: Omit<Dismissed, "id">[] = [];
  const seen = new Set<string>();
  let setAside = 0;
  let duplicates = 0;
  const overCap = Math.max(0, candidates.length - MAX_CANDIDATES);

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
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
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
    const cls = classify({
      proposed: c.proposed_type,
      topic: c.topic,
      bridge: c.bridge,
      features,
      texts: { quoteA: va.citation.quote, quoteB: vb.citation.quote, questionA: pairA.question, questionB: pairB.question },
    });
    if (cls.kind === "dismissed") {
      // A "compatible" pair is worth auditing only when the same question
      // got a different-looking answer. Pairs across different questions,
      // or the same answer given twice, are counted rather than listed so
      // they do not bury the real false positives.
      const restated = matchQuote(va.citation.quote, vb.citation.quote).ratio >= 0.8;
      const sameQuestion = features.questionSimilarity >= WEIGHTS.sameQuestionThreshold;
      // Time pairs too: "home around 9:30" and "left a bit after 9" answer
      // different questions about different events, so their closeness
      // proves nothing worth auditing.
      // A time pair across different questions is still worth listing when
      // both quotes name the same event ("we left around 11" / "we left a
      // little before 11").
      const sameEvent =
        cls.reason === "within_tolerance" &&
        topicWords(va.citation.quote).some((w) => topicWords(vb.citation.quote).includes(w));
      if ((cls.reason === "compatible" || cls.reason === "within_tolerance") && (!(sameQuestion || sameEvent) || restated)) {
        setAside++;
        continue;
      }
      // One dismissed row per pair of answers: the same pair quoted twice
      // is a duplicate, not a second false positive. A rule's reason (time
      // tolerance) beats the model's "compatible".
      const twin = dismissed.findIndex((d) => d.a.qaId === va.citation.qaId && d.b.qaId === vb.citation.qaId);
      if (twin >= 0) {
        duplicates++;
        if (!(dismissed[twin].reason === "compatible" && cls.reason === "within_tolerance")) continue;
        dismissed.splice(twin, 1);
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
      // When a rule overruled the model, the card explains the rule's view
      // and the override note keeps the model's, so the card never argues
      // with its own label.
      explanation: cls.ruleExplanation ?? base.explanation,
      overrides: cls.ruleExplanation
        ? cls.overrides.map((o) =>
            o.rule === "denial-vs-admission" && base.explanation
              ? { ...o, detail: `${o.detail}. The model's reading was: “${base.explanation}”` }
              : o,
          )
        : cls.overrides,
      features,
    });
  }

  // Cluster findings that share a quote: one contradiction can be seen
  // from two answers ("drove straight home" and "didn't stop anywhere",
  // both against "stopped at the gas station"). One card leads; the rest
  // become its supporting pairs. The same pair quoted twice is a duplicate.
  const overlaps = (x: Citation, y: Citation) =>
    x.qaId === y.qaId && !!x.span && !!y.span && x.span.start < y.span.end && y.span.start < x.span.end;
  const rank = (x: (typeof findings)[number]) =>
    SEVERITY_RANK[x.severity] * 10_000 + (x.type === "direct" ? 1000 : 0) + x.confidence;
  const clusters: { lead: (typeof findings)[number]; members: (typeof findings)[number][] }[] = [];
  for (const f of [...findings].sort((x, y) => rank(y) - rank(x))) {
    // Same topic, and one side quotes the same claim. Two different
    // contradictions can share an answer ("my brother's pickup, the old
    // stick shift one") without being one finding.
    const home = clusters.find((cl) =>
      [cl.lead, ...cl.members].some((m) => {
        const samePair = m.a.qaId === f.a.qaId && m.b.qaId === f.b.qaId;
        // The same two answers with an overlapping quote are one finding,
        // whatever topic each pass gave it.
        if (samePair) return overlaps(m.a, f.a) || overlaps(m.b, f.b);
        return m.topic === f.topic && (overlaps(m.a, f.a) || overlaps(m.b, f.b));
      }),
    );
    if (home) home.members.push(f);
    else clusters.push({ lead: f, members: [] });
  }
  let supporting = 0;
  const clustered: Omit<Finding, "id">[] = clusters.map(({ lead, members }) => {
    const support: SupportingPair[] = [];
    for (const m of members) {
      const samePair = m.a.qaId === lead.a.qaId && m.b.qaId === lead.b.qaId;
      const alreadyShown = support.some((x) => x.a.qaId === m.a.qaId && x.b.qaId === m.b.qaId);
      if (samePair || alreadyShown) {
        duplicates++;
        continue;
      }
      supporting++;
      support.push({ a: m.a, b: m.b, type: m.type, confidence: m.confidence });
    }
    return { ...lead, support };
  });
  findings.length = 0;

  // A claim one pass called compatible and another found conflicting is
  // decided by the finding: drop the "compatible" row rather than show the
  // lawyer both verdicts. A time-tolerance dismissal is dropped only when
  // it quotes the very same claims as a finding.
  const shownPairs = clustered.flatMap((f) => [{ a: f.a, b: f.b }, ...f.support]);
  for (let i = dismissed.length - 1; i >= 0; i--) {
    const d = dismissed[i];
    if (d.reason === "quote_not_found" || d.reason === "invalid_pair") continue;
    const contradicted =
      d.reason === "compatible"
        ? shownPairs.some((p) => overlaps(p.a, d.a) || overlaps(p.b, d.b))
        : shownPairs.some((p) => overlaps(p.a, d.a) && overlaps(p.b, d.b));
    if (contradicted) {
      dismissed.splice(i, 1);
      duplicates++;
    }
  }

  // Step 7: order for the lawyer - severity, then confidence, then direct first.
  clustered.sort(
    (x, y) =>
      SEVERITY_RANK[y.severity] - SEVERITY_RANK[x.severity] ||
      y.confidence - x.confidence ||
      (x.type === y.type ? 0 : x.type === "direct" ? -1 : 1) ||
      x.a.number - y.a.number,
  );

  return {
    findings: clustered.map((f, i) => ({ ...f, id: `F${i + 1}` })),
    dismissed: dismissed.map((d, i) => ({ ...d, id: `D${i + 1}` })),
    setAside,
    accounting: {
      candidates: candidates.length,
      findings: clustered.length,
      supporting,
      duplicates,
      dismissed: dismissed.length,
      setAside,
      overCap,
    },
    keyEntities: { entered, detected },
  };
}
