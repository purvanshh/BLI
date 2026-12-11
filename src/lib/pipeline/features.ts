/**
 * Step 4 (deterministic): features computed from the verified quotes and
 * their questions - never from what the model said about them.
 */
import type { Features, QAPair } from "@/lib/domain/types";
import { ABSOLUTES, HEDGES, NEGATIONS, SCOPE_TIERS } from "./lexicon";
import { contentWords, jaccard, normalize, round, words } from "./text";
import { extractTimes, minTimeGap, timeTolerance } from "./times";

/**
 * Find whole-phrase occurrences, longest phrases first, without letting
 * a shorter phrase re-match inside a longer one ("all evening" is one
 * absolute, not two). Returns each match in the order of the lexicon.
 */
export function findPhrases(text: string, lexicon: readonly string[]): string[] {
  let hay = normalize(text);
  const hits: string[] = [];
  const sorted = [...lexicon].sort((a, b) => b.length - a.length);
  for (const phrase of sorted) {
    const needle = ` ${phrase} `;
    let idx = hay.indexOf(needle);
    while (idx !== -1) {
      hits.push(phrase);
      // Blank out the match (keep the surrounding spaces) so it cannot match again.
      hay = hay.slice(0, idx + 1) + "#".repeat(phrase.length) + hay.slice(idx + 1 + phrase.length);
      idx = hay.indexOf(needle);
    }
  }
  return hits;
}

export function countHedges(text: string): string[] {
  return findPhrases(text, HEDGES);
}

export function findAbsolutes(text: string): string[] {
  return findPhrases(text, ABSOLUTES);
}

export function isNegated(text: string): boolean {
  return words(text).some(
    (w) => (NEGATIONS as readonly string[]).includes(w) || w.endsWith("n't"),
  );
}

/** Which place-scope tier a passage talks about, if any. Premises wins ties. */
export function detectScope(text: string): string | null {
  for (const [tier, terms] of Object.entries(SCOPE_TIERS)) {
    if (findPhrases(text, terms).length > 0) return tier;
  }
  return null;
}

export function questionSimilarity(qa: QAPair, qb: QAPair): number {
  return round(jaccard(contentWords(qa.question), contentWords(qb.question)), 2);
}

/**
 * Split the "Key people and places" field. Commas, semicolons and new
 * lines separate entries.
 */
export function parseKeyEntities(raw: string): string[] {
  return raw
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1)
    .slice(0, 25);
}

/**
 * An entity is mentioned when at least 60% of its content words appear.
 * "Hargrove Street warehouse" matches "the Hargrove Street area" (2 of 3)
 * but "Daniel Cho" does not match a stray "Daniel".
 */
export function mentionsEntity(text: string, entity: string): boolean {
  const target = contentWords(entity);
  if (target.length === 0) return false;
  const have = new Set(contentWords(text));
  const hit = target.filter((w) => have.has(w)).length;
  return hit / target.length >= 0.6;
}

export function extractFeatures(
  quoteA: string,
  quoteB: string,
  pairA: QAPair,
  pairB: QAPair,
  keyEntities: string[],
): Features {
  const hedgesA = countHedges(quoteA);
  const hedgesB = countHedges(quoteB);
  const timesA = extractTimes(quoteA);
  const timesB = extractTimes(quoteB);
  const gap = minTimeGap(timesA, timesB);
  const eitherHedged = hedgesA.length > 0 || hedgesB.length > 0;

  // Scope reads the question too: "I don't even know where that is" only
  // has a scope because the question named the warehouse.
  const scopeA = detectScope(`${pairA.question} ${quoteA}`);
  const scopeB = detectScope(`${pairB.question} ${quoteB}`);

  // Key entities are checked against the whole cited Q/A, because "I'd
  // never heard of him" names nobody - the question does.
  const context = `${pairA.question} ${pairA.answer} ${pairB.question} ${pairB.answer}`;

  return {
    hedges: { a: hedgesA, b: hedgesB },
    absolutes: { a: findAbsolutes(quoteA), b: findAbsolutes(quoteB) },
    negated: { a: isNegated(quoteA), b: isNegated(quoteB) },
    times: { a: timesA.map((t) => t.text), b: timesB.map((t) => t.text) },
    timeGapMinutes: gap,
    toleranceMinutes: gap === null ? null : timeTolerance(eitherHedged),
    questionSimilarity: questionSimilarity(pairA, pairB),
    scope: { a: scopeA, b: scopeB },
    keyEntities: keyEntities.filter((e) => mentionsEntity(context, e)),
  };
}
