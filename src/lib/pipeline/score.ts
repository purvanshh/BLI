/**
 * Step 6 (deterministic): confidence and severity.
 *
 * Confidence answers "how sure are we this is a contradiction".
 * Severity answers "how much does it matter". They are separate axes and
 * are never merged.
 *
 *   conf = clamp[5,95]( B + Q + A + S + T - H - P )
 *
 * The weights are hand-set priors. With a few hundred lawyer-labelled
 * pairs, keep these exact features and fit a logistic regression to
 * calibrate them - that is the path from "rules" to "model".
 */
import type {
  ConfidenceBand,
  Features,
  ScoreFactor,
  Severity,
  Topic,
} from "@/lib/domain/types";
import { MATCH_THRESHOLD } from "./verify";
import { describeGap } from "./times";

export const WEIGHTS = {
  base: { direct: 60, inferential: 45 },
  quoteFidelityMax: 10,
  absolute: 15,
  sameQuestion: 10,
  sameQuestionThreshold: 0.3,
  timeGapLarge: 15,
  timeGapSmall: 7,
  hedgePer: 5,
  hedgeCap: 20,
  scopeMismatch: 10,
  floor: 5,
  ceiling: 95,
} as const;

export const BANDS = { strong: 75, moderate: 50 } as const;

export function bandFor(confidence: number): ConfidenceBand {
  if (confidence >= BANDS.strong) return "strong";
  if (confidence >= BANDS.moderate) return "moderate";
  return "weak";
}

export interface ScoreInput {
  type: "direct" | "inferential";
  matchRatioA: number;
  matchRatioB: number;
  features: Features;
}

/** One side states an absolute, the other side affirmatively states otherwise. */
export function absoluteAgainstAffirmation(f: Features): { hit: boolean; term: string | null } {
  if (f.absolutes.a.length > 0 && f.absolutes.b.length === 0 && !f.negated.b)
    return { hit: true, term: f.absolutes.a[0] };
  if (f.absolutes.b.length > 0 && f.absolutes.a.length === 0 && !f.negated.a)
    return { hit: true, term: f.absolutes.b[0] };
  return { hit: false, term: null };
}

export function scopeMismatch(f: Features): boolean {
  return f.scope.a !== null && f.scope.b !== null && f.scope.a !== f.scope.b;
}

/** Absolutes that exclude something, as opposed to universals that assert ("all", "the whole"). */
const EXCLUSIVE = new Set(["never", "alone", "no one", "nobody", "nothing", "none", "not once", "nowhere", "anyone", "anybody", "anywhere"]);

/** Question similarity at which two answers count as related for the denial rule. */
const RELATED_QUESTIONS = 0.15;

/**
 * Two answers are related when their questions overlap, their full Q/As
 * share at least two topical words, or both are about a place.
 */
export function isRelated(f: Features): boolean {
  return f.questionSimilarity >= RELATED_QUESTIONS || f.sharedTerms >= 2 || Boolean(f.scope.a && f.scope.b);
}

export const SCOPE_BRIDGE =
  "Someone who has been in the surrounding area would know roughly where the place itself is.";

function isAffirmative(f: Features, side: "a" | "b"): boolean {
  return !f.negated[side] && f.absolutes[side].length === 0;
}

/**
 * A denial on one side met by an affirmative admission on the other.
 * Counts when the denial is absolute ("alone", "never", "nothing"), or
 * when it is a plain denial and the place scope shifts (the warehouse vs
 * that part of town). Both need one assumption to conflict, so the pair
 * is an inferred conflict, never a compatible one. A plain denial against
 * an admission at the same scope ("no key of my own" vs "borrowed a key")
 * is left to the model's judgement.
 */
export function denialAgainstAdmission(f: Features): { hit: boolean; reason: string; bridge: string } {
  const miss = { hit: false, reason: "", bridge: "" };
  if (!isRelated(f)) return miss;
  for (const [deny, admit] of [
    ["a", "b"],
    ["b", "a"],
  ] as const) {
    if (!isAffirmative(f, admit)) continue;
    // Only exclusionary absolutes deny something; "all evening" or "the
    // whole meeting" assert, and are left to the model.
    const term = f.absolutes[deny].find((t) => EXCLUSIVE.has(t));
    const earlier = deny === "a";
    if (term) {
      return {
        hit: true,
        reason: `"${term}" in the ${earlier ? "earlier" : "later"} answer is contradicted by the ${earlier ? "later" : "earlier"} admission`,
        bridge: `If what the ${earlier ? "later" : "earlier"} answer describes happened, the ${earlier ? "earlier" : "later"} "${term}" cannot be literally true.`,
      };
    }
    if (f.negated[deny] && scopeMismatch(f)) {
      return {
        hit: true,
        reason: `A denial about the ${f.scope[deny]} is met by an admission about the ${f.scope[admit]}`,
        bridge: SCOPE_BRIDGE,
      };
    }
  }
  return miss;
}

export function scoreConfidence(input: ScoreInput): {
  confidence: number;
  band: ConfidenceBand;
  factors: ScoreFactor[];
} {
  const { features: f } = input;
  const factors: ScoreFactor[] = [];

  const base = WEIGHTS.base[input.type];
  factors.push({
    code: "B",
    label: "Base",
    points: base,
    detail:
      input.type === "direct"
        ? "Direct contradiction: no extra assumption needed"
        : "Inferred conflict: depends on a bridging assumption",
  });

  const minRatio = Math.min(input.matchRatioA, input.matchRatioB);
  const fidelity = Math.round(
    (WEIGHTS.quoteFidelityMax * Math.max(0, minRatio - MATCH_THRESHOLD)) / (1 - MATCH_THRESHOLD),
  );
  factors.push({
    code: "Q",
    label: "Quote fidelity",
    points: fidelity,
    detail:
      minRatio >= 1
        ? "Both quotes match the transcript word for word"
        : `Weakest quote matches ${(minRatio * 100).toFixed(0)}% of the transcript text`,
  });

  const abs = absoluteAgainstAffirmation(f);
  factors.push({
    code: "A",
    label: "Absolute claim",
    points: abs.hit ? WEIGHTS.absolute : 0,
    detail: abs.hit
      ? `"${abs.term}" is contradicted by an affirmative statement`
      : "No absolute claim set against an affirmative one",
  });

  const same = f.questionSimilarity >= WEIGHTS.sameQuestionThreshold;
  factors.push({
    code: "S",
    label: "Same question",
    points: same ? WEIGHTS.sameQuestion : 0,
    detail: same
      ? `Questions overlap ${(f.questionSimilarity * 100).toFixed(0)}% - answers are directly comparable`
      : `Questions overlap only ${(f.questionSimilarity * 100).toFixed(0)}%`,
  });

  if (f.timeGapMinutes !== null && f.toleranceMinutes !== null) {
    const gap = f.timeGapMinutes;
    const tol = f.toleranceMinutes;
    const points =
      gap >= 2 * tol ? WEIGHTS.timeGapLarge : gap > tol ? WEIGHTS.timeGapSmall : 0;
    factors.push({
      code: "T",
      label: "Time gap",
      points,
      detail: `${describeGap(gap)} apart against a ${tol}-min tolerance${
        points === WEIGHTS.timeGapLarge ? " (over 2x)" : ""
      }`,
    });
  } else {
    factors.push({
      code: "T",
      label: "Time gap",
      points: 0,
      detail: "No clock times on both sides",
    });
  }

  const hedges = [...f.hedges.a, ...f.hedges.b];
  const hedgePenalty = Math.min(WEIGHTS.hedgeCap, hedges.length * WEIGHTS.hedgePer);
  factors.push({
    code: "H",
    label: "Hedging",
    points: hedgePenalty === 0 ? 0 : -hedgePenalty,
    detail:
      hedges.length === 0
        ? "No hedging language in either quote"
        : `${hedges.length} hedge${hedges.length > 1 ? "s" : ""}: ${hedges.map((h) => `"${h}"`).join(", ")}${
            hedges.length * WEIGHTS.hedgePer > WEIGHTS.hedgeCap ? " (capped)" : ""
          }`,
  });

  const scope = scopeMismatch(f);
  factors.push({
    code: "P",
    label: "Scope mismatch",
    points: scope ? -WEIGHTS.scopeMismatch : 0,
    detail: scope
      ? `One answer is about the ${f.scope.a}, the other about the ${f.scope.b} - the witness has an escape route`
      : "Both answers address the same scope",
  });

  const raw = factors.reduce((sum, x) => sum + x.points, 0);
  const confidence = Math.max(WEIGHTS.floor, Math.min(WEIGHTS.ceiling, raw));
  return { confidence, band: bandFor(confidence), factors };
}

const WHEREABOUTS_RE =
  /\bwhere\b|\bat home\b|\bwas home\b|\bwent out\b|\bleft (?:the|my|home)\b|\bbeen to\b|\bvisited\b|\bwhereabouts\b/i;

export function scoreSeverity(input: {
  topic: Topic;
  features: Features;
  context: string;
}): { severity: Severity; reason: string } {
  const { topic, features, context } = input;
  if (features.keyEntities.length > 0) {
    return {
      severity: "high",
      reason: `Touches key ${features.keyEntities.length > 1 ? "entities" : "entity"}: ${features.keyEntities.join(", ")}`,
    };
  }
  if (topic === "location" || WHEREABOUTS_RE.test(context)) {
    return { severity: "high", reason: "Concerns the witness's whereabouts on the date in question" };
  }
  if (topic === "time" || (features.times.a.length > 0 && features.times.b.length > 0)) {
    return { severity: "medium", reason: "Shifts the timeline on the date in question" };
  }
  if (topic === "people") {
    return { severity: "medium", reason: "Concerns contact with third parties" };
  }
  return { severity: "low", reason: "No key entity, whereabouts, timing or third-party contact" };
}
