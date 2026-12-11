/**
 * Side signal, not a contradiction type: how much more (or less) the
 * witness hedges in one session than the other. Lawyers use this to
 * argue a witness has become evasive.
 */
import type { HedgeDrift, ParsedTranscript } from "@/lib/domain/types";
import { round } from "./text";
import { countHedges } from "./features";

function stats(t: ParsedTranscript) {
  const perAnswer = t.pairs.map((p) => countHedges(p.answer).length);
  const hedges = perAnswer.reduce((a, b) => a + b, 0);
  const answers = t.pairs.length;
  return {
    answers,
    hedges,
    perAnswer: answers ? round(hedges / answers, 2) : 0,
    answersWithHedges: perAnswer.filter((n) => n > 0).length,
  };
}

export function hedgeDrift(
  a: ParsedTranscript,
  b: ParsedTranscript,
  labels: { a: string; b: string },
): HedgeDrift {
  const sa = stats(a);
  const sb = stats(b);
  const diff = sb.perAnswer - sa.perAnswer;
  const ratio = sa.perAnswer > 0 ? sb.perAnswer / sa.perAnswer : sb.perAnswer > 0 ? Infinity : 1;

  let direction: HedgeDrift["direction"] = "flat";
  if (Math.abs(diff) >= 0.5 && (ratio >= 1.75 || ratio <= 1 / 1.75)) direction = diff > 0 ? "up" : "down";

  const fmt = (s: typeof sa) => `${s.hedges} hedge${s.hedges === 1 ? "" : "s"} in ${s.answers} answers`;
  let note: string | null = null;
  if (direction === "up") {
    note = `Hedging rose sharply from ${labels.a} (${fmt(sa)}) to ${labels.b} (${fmt(sb)}). The witness is less certain now than before.`;
  } else if (direction === "down") {
    note = `Hedging fell from ${labels.a} (${fmt(sa)}) to ${labels.b} (${fmt(sb)}). The later account is more assertive.`;
  }
  return { a: sa, b: sb, note, direction };
}
