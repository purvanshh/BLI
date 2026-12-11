/**
 * Text normalisation and tokenisation shared by the parser, verifier and
 * feature extractors. Pure functions, no dependencies.
 */

/** Map typographic punctuation to ASCII so "I’d" and "I'd" compare equal. */
export function foldPunctuation(text: string): string {
  return text
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[–—―]/g, "-")
    .replace(/…/g, "...")
    .replace(/ /g, " ");
}

export interface Token {
  /** Normalised form: lower case, apostrophes kept, other punctuation dropped. */
  norm: string;
  start: number;
  end: number;
}

const TOKEN_RE = /[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g;

/** Tokenise while keeping character offsets into the original string. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    tokens.push({
      norm: m[0].toLowerCase().replace(/’/g, "'"),
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    });
  }
  return tokens;
}

export function words(text: string): string[] {
  return tokenize(text).map((t) => t.norm);
}

/** Lower case, ASCII punctuation, single spaces. Used for phrase lookups. */
export function normalize(text: string): string {
  return ` ${words(foldPunctuation(text)).join(" ")} `;
}

/**
 * Function words that carry no topical content. Used for question
 * similarity and key-entity matching only; never for quote verification,
 * where every word counts.
 */
const STOPWORDS = new Set(
  `a about again all also am an and any are as at be been before being but by can could
  did do does doing done during each else ever for from had has have having he her here him
  his how i i'd i'm i've if in into is it it's its just last let me mentioned more my myself
  no nor not now of on once one or our out over own said say saying she should so some such
  than that the their them then there these they this those through to too under until up
  very was way we were what when where which while who whom why will with would you you're
  your yours yourself again tell walk me now`.split(/\s+/),
);

export function contentWords(text: string): string[] {
  return words(foldPunctuation(text)).filter((w) => !STOPWORDS.has(w) && w.length > 1);
}

export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 && setB.size === 0) return 0;
  let inter = 0;
  for (const x of setA) if (setB.has(x)) inter++;
  return inter / (setA.size + setB.size - inter);
}

export function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
