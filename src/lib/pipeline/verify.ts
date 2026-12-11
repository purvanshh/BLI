/**
 * Step 3 (deterministic): check that every quote the model returned
 * actually exists in the answer it cites.
 *
 * The model is told to quote verbatim, but models paraphrase, tidy
 * punctuation, or cite the wrong question. We normalise case and
 * punctuation, then slide a window over the answer's tokens and take the
 * best in-order token overlap. Below the threshold the quote is treated
 * as invented and the whole candidate is rejected.
 */
import type { Citation, QAPair } from "@/lib/domain/types";
import { foldPunctuation, round, tokenize, type Token } from "./text";

export const MATCH_THRESHOLD = 0.9;

/**
 * Upper bound on fuzzy-match work (token comparisons) per fragment. Both
 * the transcript and the model's quote are untrusted, and the window
 * search is O(answer × quote²); without a bound one long answer plus a
 * long quote can block the server's event loop.
 */
export const FUZZY_WORK_BUDGET = 20_000_000;

export interface MatchResult {
  ratio: number;
  span: { start: number; end: number } | null;
}

/** Longest common subsequence length of two token arrays. */
function lcs(a: string[], b: string[]): number {
  const dp = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let prev = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

function indexOfSequence(hay: string[], needle: string[]): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/**
 * Match one contiguous fragment of a quote against the answer tokens.
 * Windows a little wider and narrower than the fragment are tried so a
 * dropped or added word only costs one token.
 */
function matchFragment(fragment: string[], answer: Token[]): { ratio: number; start: number; end: number } {
  const n = fragment.length;
  const words = answer.map((t) => t.norm);
  let best = { ratio: 0, start: 0, end: 0 };
  if (n === 0 || words.length === 0) return best;

  // Fast path: an exact token-sequence match is the common case.
  const exact = indexOfSequence(words, fragment);
  if (exact !== -1) return { ratio: 1, start: exact, end: exact + n - 1 };

  // Fuzzy path, only when its cost is bounded. Otherwise the quote is
  // treated as not found rather than risking a stalled server.
  let slack = Math.max(1, Math.ceil(n * 0.15));
  const cost = (s: number) => (2 * s + 1) * words.length * n * (n + s);
  if (cost(slack) > FUZZY_WORK_BUDGET) slack = 0;
  if (cost(slack) > FUZZY_WORK_BUDGET) return best;
  for (let size = Math.max(1, n - slack); size <= Math.min(words.length, n + slack); size++) {
    for (let i = 0; i + size <= words.length; i++) {
      const window = words.slice(i, i + size);
      const common = lcs(fragment, window);
      // Penalise both missing and extra words: F-measure of the overlap.
      const ratio = (2 * common) / (n + size);
      if (ratio > best.ratio) best = { ratio, start: i, end: i + size - 1 };
      if (ratio === 1) return best;
    }
  }
  return best;
}

/**
 * Score how well `quote` is supported by `answer`. Quotes with an
 * ellipsis are split and each fragment must be found in order.
 */
export function matchQuote(quote: string, answer: string): MatchResult {
  const answerTokens = tokenize(foldPunctuation(answer));
  const fragments = foldPunctuation(quote)
    .split(/\.\.\.|\[\s*\.\.\.\s*\]/)
    .map((f) => tokenize(f).map((t) => t.norm))
    .filter((f) => f.length > 0);

  if (fragments.length === 0 || answerTokens.length === 0) return { ratio: 0, span: null };

  let totalTokens = 0;
  let weighted = 0;
  let spanStart = Number.POSITIVE_INFINITY;
  let spanEnd = -1;
  for (const frag of fragments) {
    const m = matchFragment(frag, answerTokens);
    totalTokens += frag.length;
    weighted += m.ratio * frag.length;
    if (m.ratio > 0) {
      spanStart = Math.min(spanStart, answerTokens[m.start].start);
      spanEnd = Math.max(spanEnd, answerTokens[m.end].end);
    }
  }
  const ratio = round(weighted / totalTokens, 3);
  return {
    ratio,
    span: spanEnd >= 0 ? { start: spanStart, end: spanEnd } : null,
  };
}

export interface VerifiedQuote {
  ok: boolean;
  citation: Citation;
}

/**
 * Verify a quote against its cited Q/A pair. If it is not found there but
 * is found (at the threshold) in a different answer of the same
 * deposition, re-attribute it and record the correction - the quote is
 * real, only the pointer was wrong.
 */
export function verifyQuote(
  quote: string,
  citedId: string,
  pairs: QAPair[],
): VerifiedQuote {
  const cited = pairs.find((p) => p.id === citedId);
  const direct = cited ? matchQuote(quote, cited.answer) : { ratio: 0, span: null };

  if (cited && direct.ratio >= MATCH_THRESHOLD) {
    return {
      ok: true,
      citation: {
        qaId: cited.id,
        side: cited.side,
        number: cited.number,
        quote: quote.trim(),
        span: direct.span,
        matchRatio: direct.ratio,
      },
    };
  }

  let best: { pair: QAPair; match: MatchResult } | null = null;
  for (const pair of pairs) {
    if (pair.id === citedId) continue;
    const m = matchQuote(quote, pair.answer);
    if (!best || m.ratio > best.match.ratio) best = { pair, match: m };
  }
  if (best && best.match.ratio >= MATCH_THRESHOLD) {
    return {
      ok: true,
      citation: {
        qaId: best.pair.id,
        side: best.pair.side,
        number: best.pair.number,
        quote: quote.trim(),
        span: best.match.span,
        matchRatio: best.match.ratio,
        correctedFrom: citedId,
      },
    };
  }

  const fallback = cited ?? pairs[0];
  return {
    ok: false,
    citation: {
      qaId: cited ? cited.id : citedId,
      side: fallback?.side ?? (citedId.startsWith("B") ? "B" : "A"),
      number: cited?.number ?? 0,
      quote: quote.trim(),
      span: null,
      matchRatio: direct.ratio,
    },
  };
}
