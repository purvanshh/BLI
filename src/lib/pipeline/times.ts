/**
 * Clock-time extraction and gap arithmetic.
 *
 * Deliberately narrow: depositions talk about times of day ("7pm",
 * "around 10", "midnight"), and a general date parser over-reads
 * ("November 3rd" is not a time). Each mention becomes a set of candidate
 * minutes-after-midnight because "10" without am/pm could be 10:00 or
 * 22:00. Gaps are computed on a 24h circle and take the most charitable
 * reading, so the witness always gets the benefit of the doubt.
 */
import { foldPunctuation } from "./text";

export interface TimeMention {
  text: string;
  /** Candidate readings in minutes after midnight (0-1439). */
  minutes: number[];
}

const DAY = 24 * 60;

/** Words that make a bare number ("around 10") read as a clock time. */
const TIME_CUES = "around|about|at|by|until|till|til|maybe|before|after|past|near|roughly|approximately|like|or|to|between|and";

const PATTERNS: { re: RegExp; read: (m: RegExpMatchArray) => number[] | null }[] = [
  {
    // 10:30, 7:30pm, 7:30 p.m.
    re: /\b(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?/gi,
    read: (m) => clock(+m[1], +m[2], m[3]),
  },
  {
    // 7pm, 7 p.m., 11 o'clock
    re: /\b(\d{1,2})\s*(a\.?m\.?|p\.?m\.?|o'clock)/gi,
    read: (m) => clock(+m[1], 0, m[2].toLowerCase().startsWith("o") ? undefined : m[2]),
  },
  { re: /\bmidnight\b/gi, read: () => [0] },
  { re: /\bnoon\b|\bmidday\b/gi, read: () => [12 * 60] },
  {
    // "around 10", "maybe 10" - a bare hour only counts after a cue word.
    re: new RegExp(`\\b(?:${TIME_CUES})\\s+(\\d{1,2})(?![\\d:])(?!\\s*(?:a\\.?m|p\\.?m|o'clock|minutes?|mins?|hours?|hrs?|years?|days?|weeks?|months?|th|st|nd|rd|%|people|times))\\b`, "gi"),
    read: (m) => clock(+m[1], 0, undefined),
  },
];

function clock(hour: number, minute: number, meridiem: string | undefined): number[] | null {
  if (minute > 59 || hour > 24) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    const pm = meridiem.toLowerCase().startsWith("p");
    const h = (hour % 12) + (pm ? 12 : 0);
    return [h * 60 + minute];
  }
  if (hour === 24) return [minute];
  if (hour === 0 || hour > 12) return [hour * 60 + minute];
  if (hour === 12) return [12 * 60 + minute, minute];
  // Ambiguous: could be morning or evening.
  return [hour * 60 + minute, (hour + 12) * 60 + minute];
}

export function extractTimes(text: string): TimeMention[] {
  const src = foldPunctuation(text);
  const found: { index: number; end: number; mention: TimeMention }[] = [];
  for (const { re, read } of PATTERNS) {
    for (const m of src.matchAll(re)) {
      const index = m.index ?? 0;
      const end = index + m[0].length;
      // Earlier (more specific) patterns win over later overlapping ones.
      if (found.some((f) => index < f.end && end > f.index)) continue;
      const minutes = read(m);
      if (minutes) found.push({ index, end, mention: { text: m[0].trim(), minutes } });
    }
  }
  return found.sort((a, b) => a.index - b.index).map((f) => f.mention);
}

function circularGap(a: number, b: number): number {
  const d = Math.abs(a - b) % DAY;
  return Math.min(d, DAY - d);
}

/**
 * Smallest gap between any reading of any mention on side A and any on
 * side B. A witness who says "10, maybe 10:30" gave a range; we compare
 * against its nearest edge.
 */
export function minTimeGap(a: TimeMention[], b: TimeMention[]): number | null {
  if (a.length === 0 || b.length === 0) return null;
  let best = Number.POSITIVE_INFINITY;
  for (const ma of a)
    for (const mb of b)
      for (const x of ma.minutes) for (const y of mb.minutes) best = Math.min(best, circularGap(x, y));
  return best;
}

export const EXACT_TOLERANCE_MIN = 10;
export const HEDGED_TOLERANCE_MIN = 30;

/** 10 minutes for exact times, 30 when either side is hedged. */
export function timeTolerance(eitherHedged: boolean): number {
  return eitherHedged ? HEDGED_TOLERANCE_MIN : EXACT_TOLERANCE_MIN;
}

export function describeGap(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
