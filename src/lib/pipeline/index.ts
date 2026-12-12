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
import { DISMISSAL_LABELS, SET_ASIDE_REASONS, classify } from "./classify";
import { detectKeyEntities, extractFeatures, parseKeyEntities, topicWords } from "./features";
import { denialAgainstAdmission, isRelated, scoreConfidence, scoreSeverity, WEIGHTS } from "./score";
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
  let duplicates = 0;
  let unrelated = 0;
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

    // A "compatible" pairing of answers that share nothing at all is not a
    // candidate: there is no claim on one side for the other to meet.
    if (c.proposed_type === "false_positive" && !isRelated(features)) {
      unrelated++;
      continue;
    }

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
      // A repeat says the same thing, numbers included: "6:40 in the
      // morning" vs "Around 6:30 in the morning" is a time pair, not a repeat.
      const numbers = (x: string) => (x.match(/\d+(?::\d+)?/g) ?? []).join(",");
      const restated =
        matchQuote(va.citation.quote, vb.citation.quote).ratio >= 0.8 &&
        numbers(va.citation.quote) === numbers(vb.citation.quote);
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
        // Listed in a separate "Set aside" group, never silently dropped.
        const reason = restated ? "repeated" : "different_questions";
        if (dismissed.some((d) => d.a.qaId === va.citation.qaId && d.b.qaId === vb.citation.qaId)) {
          duplicates++;
          continue;
        }
        dismissed.push({
          ...base,
          reason,
          reasonLabel: DISMISSAL_LABELS[reason],
          detail: restated
            ? "Both depositions give the same answer; there is nothing to compare."
            : "These answers respond to different questions, and nothing in them conflicts.",
          a: va.citation,
          b: vb.citation,
        });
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
      quotes: `${va.citation.quote} ${vb.citation.quote}`,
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
      // A rule that changed the type writes the bridge; otherwise the model's.
      bridge: cls.type === "inferential" ? (cls.ruleBridge ?? c.bridge.trim()) : null,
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
  // Lead with the strongest pair; among equals, the pair that answers the
  // same question ("Did you leave the depot?" both times) is the canonical one.
  const rank = (x: (typeof findings)[number]) =>
    SEVERITY_RANK[x.severity] * 10_000 +
    (x.features.questionSimilarity >= WEIGHTS.sameQuestionThreshold || x.features.polarityFlip ? 2000 : 0) +
    (x.type === "direct" ? 1000 : 0) +
    x.confidence;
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
  const question = (side: "A" | "B", id: string) =>
    (side === "A" ? input.a : input.b).pairs.find((p) => p.id === id)?.question ?? "";
  const shares = (x: string, y: string) => topicWords(x).some((w) => topicWords(y).includes(w));
  /**
   * A pair is attached as supporting evidence only if it conflicts on its
   * own: it answers the same question, it passes the denial check
   * (the admission touches what was denied), or its other quote restates
   * the lead's claim. "Never met her or spoken to her" vs "I left them on
   * her desk" shares a quote with a real finding but conflicts with
   * nothing, so it is never shown under it.
   */
  const supportsOnItsOwn = (lead: (typeof findings)[number], m: (typeof findings)[number]) => {
    if (m.features.questionSimilarity >= WEIGHTS.sameQuestionThreshold) return true;
    const texts = { quoteA: m.a.quote, quoteB: m.b.quote, questionA: question("A", m.a.qaId), questionB: question("B", m.b.qaId) };
    // Only the specific denial checks count here (a person for "alone", a
    // place for "anywhere" or "straight", a scope shift). A generic shared
    // word ("never left the depot" / "got to the depot") is the setting,
    // not the thing denied.
    const d = denialAgainstAdmission(m.features, texts, { related: true });
    if (d.hit && d.kind !== "shared") return true;
    if (overlaps(lead.a, m.a)) return shares(m.b.quote, lead.b.quote);
    if (overlaps(lead.b, m.b)) return shares(m.a.quote, lead.a.quote);
    return false;
  };
  const clustered: Omit<Finding, "id">[] = clusters.map(({ lead, members }) => {
    const support: SupportingPair[] = [];
    for (const m of members) {
      const samePair = m.a.qaId === lead.a.qaId && m.b.qaId === lead.b.qaId;
      const alreadyShown = support.some((x) => x.a.qaId === m.a.qaId && x.b.qaId === m.b.qaId);
      if (samePair || alreadyShown) {
        duplicates++;
        continue;
      }
      if (!supportsOnItsOwn(lead, m)) {
        const shared = overlaps(lead.a, m.a) ? m.a.quote : m.b.quote;
        dismissed.push({
          origin: m.origin,
          proposedType: m.proposedType,
          topic: m.topic,
          explanation: m.explanation,
          reason: "weak_support",
          reasonLabel: DISMISSAL_LABELS.weak_support,
          detail: `Shares “${shared}” with a finding, but these two answers do not conflict on their own, so they are not shown as evidence for it.`,
          a: m.a,
          b: m.b,
        });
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
    // Only the model's "compatible" verdict can be overruled by a finding;
    // a time-tolerance dismissal is arithmetic and always stays.
    if (d.reason !== "compatible") continue;
    // Only the very same claims on both sides: a compatible verdict on a
    // different claim from the same answer ("from 1 until about 5" next to
    // a finding about leaving) stays listed.
    const contradicted = shownPairs.some((p) => overlaps(p.a, d.a) && overlaps(p.b, d.b));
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

  // One row per pair of answers in Dismissed, under its strongest reason.
  const PRECEDENCE: Dismissed["reason"][] = [
    "within_tolerance", "compatible", "no_bridge", "weak_support", "different_questions", "repeated",
  ];
  const strength = (d: Omit<Dismissed, "id">) => {
    const i = PRECEDENCE.indexOf(d.reason);
    return i < 0 ? -1 : PRECEDENCE.length - i;
  };
  const byPair = new Map<string, Omit<Dismissed, "id">>();
  const kept: Omit<Dismissed, "id">[] = [];
  for (const d of dismissed) {
    if (d.reason === "quote_not_found" || d.reason === "invalid_pair") {
      kept.push(d);
      continue;
    }
    const key = `${d.a.qaId}|${d.b.qaId}`;
    const prev = byPair.get(key);
    if (prev) duplicates++;
    if (!prev || strength(d) > strength(prev)) byPair.set(key, d);
  }
  dismissed.length = 0;
  dismissed.push(...byPair.values(), ...kept);

  const setAside = dismissed.filter((d) => SET_ASIDE_REASONS.includes(d.reason)).length;
  return {
    findings: clustered.map((f, i) => ({ ...f, id: `F${i + 1}` })),
    dismissed: dismissed.map((d, i) => ({ ...d, id: `D${i + 1}` })),
    setAside,
    accounting: {
      candidates: candidates.length,
      findings: clustered.length,
      supporting,
      duplicates,
      dismissed: dismissed.length - setAside,
      setAside,
      overCap,
      unrelated,
    },
    keyEntities: { entered, detected },
  };
}
