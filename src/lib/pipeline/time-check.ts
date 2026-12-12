/**
 * A deterministic recall check for clock times. When the same question
 * gets a clock time in both depositions, the pair is proposed here even
 * if the model left it out, so the time rules (tolerance, same-question
 * conflict) always get to decide it. Proposals still go through quote
 * verification and the rules like any model candidate.
 */
import type { ProposedCandidate } from "@/lib/domain/candidates";
import type { ParsedTranscript } from "@/lib/domain/types";
import { questionSimilarity } from "./features";
import { WEIGHTS } from "./score";
import { CLEAR_CLOCK, extractTimes, TIME_QUESTION } from "./times";

/** Sentences, then clauses: the quote is the clause that carries the time. */
function sentences(answer: string): string[] {
  return answer
    .split(/(?<=[.!?])\s+/)
    .flatMap((s) => s.split(/,\s+|\s+(?:and|but|then)\s+/))
    .map((s) => s.trim().replace(/[.!?]+$/, ""))
    .filter((s) => s.length > 0);
}

function hasTimesBothSides(c: ProposedCandidate): boolean {
  return extractTimes(c.quote_1).length > 0 && extractTimes(c.quote_2).length > 0;
}

export function timeCheckCandidates(
  a: ParsedTranscript,
  b: ParsedTranscript,
  existing: ProposedCandidate[],
): ProposedCandidate[] {
  const out: ProposedCandidate[] = [];
  for (const pa of a.pairs) {
    const timedA = sentences(pa.answer).filter((s) => extractTimes(s).length > 0);
    if (timedA.length === 0) continue;
    for (const pb of b.pairs) {
      if (questionSimilarity(pa, pb) < WEIGHTS.sameQuestionThreshold) continue;
      // "About ten" deliveries is a count; only pair numbers as times when
      // a question asks about time or both answers state a clear clock time.
      const asksTime = TIME_QUESTION.test(pa.question) || TIME_QUESTION.test(pb.question);
      if (!asksTime && !(CLEAR_CLOCK.test(pa.answer) && CLEAR_CLOCK.test(pb.answer))) continue;
      const timedB = sentences(pb.answer).filter((s) => extractTimes(s).length > 0);
      if (timedB.length === 0) continue;
      const covered = existing.some(
        (c) =>
          c.qa_id_1.trim().toUpperCase() === pa.id && c.qa_id_2.trim().toUpperCase() === pb.id && hasTimesBothSides(c),
      );
      if (covered) continue;
      const quoteA = timedA[0];
      const quoteB = timedB[0];
      const ta = extractTimes(quoteA).map((t) => t.text).join(", ");
      const tb = extractTimes(quoteB).map((t) => t.text).join(", ");
      out.push({
        qa_id_1: pa.id,
        qa_id_2: pb.id,
        quote_1: quoteA,
        quote_2: quoteB,
        proposed_type: "false_positive",
        topic: "time",
        bridge: "Both answers give a clock time in reply to the same question.",
        explanation: `Asked the same question, the witness gave ${ta} in one deposition and ${tb} in the other.`,
        origin: "time-check",
      });
    }
  }
  return out;
}
