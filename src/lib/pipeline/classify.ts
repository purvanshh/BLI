/**
 * Step 5 (deterministic): decide the final type.
 *
 * The model's proposed type is the starting point; these rules override
 * it wherever the evidence is mechanical. Each override is recorded and
 * shown in the UI, so a lawyer can see when (and why) we disagreed with
 * the model. The rules run in a fixed order; the first terminal rule wins.
 */
import type { ContradictionType, DismissalReason, Features, Override, Topic } from "@/lib/domain/types";
import { denialAgainstAdmission, denialSide, SCOPE_BRIDGE, scopeMismatch, WEIGHTS, type PairTexts } from "./score";
import { describeGap } from "./times";
import { topicWords } from "./features";

export const MIN_BRIDGE_CHARS = 12;

export type Classification =
  | {
      kind: "finding";
      type: "direct" | "inferential";
      overrides: Override[];
      /** A bridge written by a rule, used when the model gave none for this type. */
      ruleBridge: string | null;
      /** An explanation written by a rule, replacing the model's when a rule overruled it. */
      ruleExplanation: string | null;
    }
  | { kind: "dismissed"; reason: DismissalReason; detail: string; overrides: Override[] };

/** Dismissals listed in their own "Set aside" group rather than the main audit list. */
export const SET_ASIDE_REASONS: DismissalReason[] = ["different_questions", "repeated", "weak_support"];

export const DISMISSAL_LABELS: Record<DismissalReason, string> = {
  within_tolerance: "Within time tolerance",
  compatible: "Compatible statements",
  no_bridge: "No bridging assumption",
  quote_not_found: "Quote not found in transcript",
  invalid_pair: "Not a cross-deposition pair",
  different_questions: "Different questions",
  repeated: "Same answer repeated",
  weak_support: "Does not conflict on its own",
};

export function classify(input: {
  proposed: ContradictionType;
  topic: Topic;
  bridge: string;
  features: Features;
  /** The quotes and questions; without them no denial can be promoted. */
  texts?: PairTexts;
}): Classification {
  const { proposed, topic, features: f } = input;
  const overrides: Override[] = [];
  let type: ContradictionType = proposed;
  const hasBridge = input.bridge.trim().length >= MIN_BRIDGE_CHARS;
  const sameQuestion = f.questionSimilarity >= WEIGHTS.sameQuestionThreshold;

  const set = (to: ContradictionType, rule: string, detail: string) => {
    if (to !== type) overrides.push({ rule, from: type, to, detail });
    type = to;
  };

  // Rule 1 - time pairs are decided by arithmetic, not opinion.
  // A pair the model already called compatible gets the arithmetic as its
  // stated reason whatever topic it was filed under; promotion to direct
  // still needs a time topic.
  const timed = f.timeGapMinutes !== null && f.toleranceMinutes !== null;
  // Two quotes about the same event ("at the depot from 1 until about 5" /
  // "got to the depot around quarter past one") whose times agree are not a
  // conflict, whatever the model called them. "Home at 9" vs "the bar at
  // 9" share no topic word, so they are left alone.
  const sameEvent =
    !!input.texts && topicWords(input.texts.quoteA).some((w) => topicWords(input.texts!.quoteB).includes(w));
  if (timed && (topic === "time" || proposed === "false_positive" || sameEvent)) {
    const gap = f.timeGapMinutes as number;
    const tol = f.toleranceMinutes as number;
    if (gap <= tol) {
      set("false_positive", "time-within-tolerance", `${describeGap(gap)} apart is inside the ${tol}-min tolerance`);
      return {
        kind: "dismissed",
        reason: "within_tolerance",
        detail: `Times are ${describeGap(gap)} apart, inside the ${tol}-minute tolerance${
          tol > 10 ? " for hedged answers" : ""
        }. Imprecision, not a changed story.`,
        overrides,
      };
    }
    if (sameQuestion && topic === "time") {
      set(
        "direct",
        "same-question-time-conflict",
        `Same question answered ${describeGap(gap)} apart, beyond the ${tol}-min tolerance`,
      );
    }
  }

  // Rule 2 - a denial met by a later admission is never "compatible".
  // Dismiss only when both statements can be true with no extra
  // assumption; a denial ("alone", "never", "don't know where that is")
  // against an affirmative admission needs one, so it is an inferred
  // conflict with that assumption written out.
  let ruleBridge: string | null = null;
  let ruleExplanation: string | null = null;
  if (type === "false_positive") {
    const d = denialAgainstAdmission(f, input.texts);
    if (d.hit) {
      ruleBridge = d.bridge;
      ruleExplanation = d.explanation;
      set("inferential", "denial-vs-admission", d.reason);
    }
  }

  if (type === "false_positive") {
    return {
      kind: "dismissed",
      reason: "compatible",
      detail:
        input.bridge.trim().length >= MIN_BRIDGE_CHARS
          ? input.bridge.trim()
          : "The statements can both be true; no rule found a conflict.",
      overrides,
    };
  }

  // Rule 3 - a direct pair across different place scopes needs a bridge.
  if (type === "direct" && scopeMismatch(f)) {
    set(
      "inferential",
      "scope-shift",
      `Scope differs (${f.scope.a} vs ${f.scope.b}); conflict depends on an inference`,
    );
    if (!hasBridge) ruleBridge = SCOPE_BRIDGE;
  }

  // Rule 4 - an absolute answer set against a hedged answer to a
  // different question is not self-evidently a contradiction.
  if (type === "direct" && !sameQuestion) {
    const hedgedB = f.hedges.b.length > 0 && f.absolutes.b.length === 0 && f.absolutes.a.length > 0;
    const hedgedA = f.hedges.a.length > 0 && f.absolutes.a.length === 0 && f.absolutes.b.length > 0;
    if (hedgedA || hedgedB) {
      set(
        "inferential",
        "hedged-different-question",
        "Absolute claim versus a hedged answer to a different question",
      );
    }
  }

  // Rule 4a - across different questions, a denial against an admission
  // whose quote never names the denied thing ("No, I was not" inside the
  // hospital / "signed it at the nurses' station") is linked only by an
  // assumption, so it is inferred, with that assumption written out.
  if (type === "direct" && !sameQuestion && !f.polarityFlip && input.texts) {
    const deny = denialSide(f);
    if (deny) {
      const t = input.texts;
      const q = { a: t.quoteA, b: t.quoteB };
      const qq = { a: t.questionA, b: t.questionB };
      const admit = deny === "a" ? "b" : "a";
      const namesIt = topicWords(q[deny]).some((w) => topicWords(q[admit]).includes(w));
      if (!namesIt) {
        set("inferential", "cross-question-inference", "Different questions; the admission does not name what was denied");
        const clean = (x: string) => x.trim().replace(/[.!]+$/, "");
        ruleBridge = `If “${clean(q[admit])}” is true, the answer to “${qq[deny].trim()}” cannot have been “${clean(q[deny])}”.`;
      }
    }
  }

  // Rule 4b - asked the same question, a denial met by an admission that
  // touches it ("Did you leave the depot?" "No, never" / "Yes, I walked to
  // the corner store") needs no assumption: it is direct.
  // A scope shift (the warehouse vs that part of town) always needs its
  // assumption, so it is never made direct here.
  if (type === "inferential" && (sameQuestion || f.polarityFlip) && !scopeMismatch(f) && input.texts) {
    const d = denialAgainstAdmission(f, input.texts);
    if (d.hit && d.kind !== "scope") {
      set("direct", "same-question-denial", "Same question answered with a denial, then an admission");
    }
  }

  // Rule 5 - an inferential finding must state its bridge.
  if (type === "inferential" && !hasBridge && !ruleBridge) {
    set("false_positive", "missing-bridge", "Inferential conflict with no stated bridging assumption");
    return {
      kind: "dismissed",
      reason: "no_bridge",
      detail: "Flagged as an inferred conflict, but no assumption links the two statements.",
      overrides,
    };
  }

  return { kind: "finding", type: type as "direct" | "inferential", overrides, ruleBridge, ruleExplanation };
}
