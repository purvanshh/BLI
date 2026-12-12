/**
 * Step 4 (deterministic): features computed from the verified quotes and
 * their questions - never from what the model said about them.
 */
import type { Features, QAPair } from "@/lib/domain/types";
import { ABSOLUTES, HEDGES, NEGATIONS, SCOPE_TIERS } from "./lexicon";
import { contentWords, jaccard, normalize, round, words } from "./text";
import { minTimeGap, timeTolerance, timesInAnswer } from "./times";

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

/** Verbs and fillers every testimony uses; sharing them says nothing about topic. */
export const GENERIC = new Set(
  `know knew known don't didn't doesn't isn't wasn't can't couldn't won't think thought remember recall mean
  said say says really just like sure maybe around about time went go going came come back got get getting
  told tell asked ask yes yeah okay well even still also much many thing things something anything
  impact crash accident incident event`.split(/\s+/),
);

const opensYes = (a: string) => /^\s*(?:yes|yeah|yep|i did|i have)\b/i.test(a);
const opensNo = (a: string) => /^\s*(?:no|nope|never|i didn't|i did not|i have not|i haven't)\b/i.test(a);

export function polarityFlip(qa: QAPair, qb: QAPair): boolean {
  const sameSubject = topicWords(qa.question).some((w) => topicWords(qb.question).includes(w));
  const flipped = (opensNo(qa.answer) && opensYes(qb.answer)) || (opensYes(qa.answer) && opensNo(qb.answer));
  return sameSubject && flipped;
}

export function sharedTerms(qa: QAPair, qb: QAPair): number {
  const words = (p: QAPair) => contentWords(`${p.question} ${p.answer}`).filter((w) => !GENERIC.has(w));
  const b = new Set(words(qb));
  return new Set(words(qa).filter((w) => b.has(w))).size;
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

/** Capitalised words that are not names: question openers, months, days. */
const NOT_NAMES = new Set(
  `a an and as at but by did do does for had has have he her his how i if in is it its me mr mrs ms dr my no
  now of on or our she so tell that the their then there they this to was we were what when where which who
  why will with would yes you your walk q
  january february march april may june july august september october november december
  monday tuesday wednesday thursday friday saturday sunday`.split(/\s+/),
);

function namesIn(text: string): string[] {
  const out: string[] = [];
  // Runs of capitalised words, e.g. "Daniel Cho", "Hargrove Street", "Mr. Hale".
  for (const m of text.matchAll(/(?:[A-Z][a-z]+\.?\s+)*[A-Z][a-z]+/g)) {
    const words = m[0].split(/\s+/).map((w) => w.replace(/\.$/, ""));
    const kept = words.filter((w) => !NOT_NAMES.has(w.toLowerCase()));
    if (kept.length === 0) continue;
    const start = m.index ?? 0;
    const sentenceStart = start === 0 || /[.?!]\s*$/.test(text.slice(0, start));
    // A lone capitalised word that opens a sentence is just a sentence start.
    if (kept.length === 1 && sentenceStart && kept[0] === words[0]) continue;
    if (kept.join(" ").length >= 3) out.push(kept.join(" "));
  }
  return out;
}

/**
 * Key people and places the examining lawyer asked about in both
 * depositions. Re-examining a name months later marks it as central to
 * the case, so findings that touch it rank high severity even when the
 * "Key people and places" field is left empty.
 */
export function detectKeyEntities(a: { pairs: QAPair[] }, b: { pairs: QAPair[] }): string[] {
  const qa = a.pairs.map((p) => p.question).join(" ");
  const qb = b.pairs.map((p) => p.question).join(" ");
  const found: string[] = [];
  for (const name of [...new Set(namesIn(qa))]) {
    if (mentionsEntity(qb, name) && !found.some((f) => mentionsEntity(f, name))) found.push(name);
  }
  return found.slice(0, 10);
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
  const timesA = timesInAnswer(quoteA, pairA.question, pairB.question);
  const timesB = timesInAnswer(quoteB, pairB.question, pairA.question);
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
    sharedTerms: sharedTerms(pairA, pairB),
    polarityFlip: polarityFlip(pairA, pairB),
    scope: { a: scopeA, b: scopeB },
    keyEntities: keyEntities.filter((e) => mentionsEntity(context, e)),
  };
}


/* ------------------------------------------------------------------ */
/* What a denial is about, and whether an admission touches it        */
/* ------------------------------------------------------------------ */

const PERSON_NOUNS = new Set(
  `neighbor neighbour friend friends brother sister mother father mom dad wife husband partner son daughter
  colleague coworker boss supervisor manager defendant officer someone somebody people person man woman guy
  he she they him her them visitor guest driver courier client customer`.split(/\s+/),
);

const PLACE_NOUNS = new Set(
  `station store shop street road bar restaurant cafe diner house home office building warehouse park lot
  garage market mall hotel motel hospital bank church school club gym apartment unit room area town city
  place pharmacy`.split(/\s+/),
);

/** Proper names (people, places, firms) in a passage: "Detroit", "Helen Brandt". */
export function properNames(text: string): string[] {
  return namesIn(text).map((n) => n.toLowerCase());
}

/** The admission names or describes a person ("my neighbor", "Tom", "the defendant"). */
export function mentionsPerson(text: string): boolean {
  if (words(text).some((w) => PERSON_NOUNS.has(w))) return true;
  return namesIn(text).length > 0;
}

/** The admission names a place ("the gas station on Delta Street", "that part of town"). */
export function mentionsPlace(text: string): boolean {
  return words(text).some((w) => PLACE_NOUNS.has(w)) || detectScope(text) !== null;
}

/**
 * Topical words of a quote: content words minus negations, absolutes and
 * words every testimony uses. "No, I didn't stop anywhere." -> ["stop"].
 */
/** Parts of the day and dates: they anchor a statement in time but are not its subject. */
const TIME_WORDS = new Set(
  `morning afternoon evening night tonight today yesterday day days week weekend weekly hour hours minute minutes
  january february march april may june july august september october november december
  monday tuesday wednesday thursday friday saturday sunday`.split(/\s+/),
);

export function topicWords(text: string): string[] {
  const drop = new Set<string>([...NEGATIONS, ...ABSOLUTES.flatMap((a) => a.split(" "))]);
  return contentWords(text).filter(
    (w) => !GENERIC.has(w) && !drop.has(w) && !TIME_WORDS.has(w) && !/^\d/.test(w) && !/^\d+(st|nd|rd|th)$/.test(w),
  );
}
