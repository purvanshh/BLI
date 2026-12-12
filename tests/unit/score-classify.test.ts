import { describe, expect, it } from "vitest";
import type { Features } from "@/lib/domain/types";
import { classify } from "@/lib/pipeline/classify";
import { bandFor, scoreConfidence, scoreSeverity } from "@/lib/pipeline/score";

function features(over: Partial<Features> = {}): Features {
  return {
    hedges: { a: [], b: [] },
    absolutes: { a: [], b: [] },
    negated: { a: false, b: false },
    times: { a: [], b: [] },
    timeGapMinutes: null,
    toleranceMinutes: null,
    questionSimilarity: 0,
    sharedTerms: 0,
    polarityFlip: false,
    scope: { a: null, b: null },
    keyEntities: [],
    ...over,
  };
}

const points = (r: ReturnType<typeof scoreConfidence>, code: string) => r.factors.find((f) => f.code === code)!.points;

describe("scoreConfidence factors", () => {
  it("B: direct starts at 60, inferential at 45", () => {
    expect(points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: 1, features: features() }), "B")).toBe(60);
    expect(points(scoreConfidence({ type: "inferential", matchRatioA: 1, matchRatioB: 1, features: features() }), "B")).toBe(45);
  });

  it("Q: linear from 0 at 0.9 to 10 at 1.0, using the weaker quote", () => {
    const at = (r: number) => points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: r, features: features() }), "Q");
    expect(at(1)).toBe(10);
    expect(at(0.95)).toBe(5);
    expect(at(0.9)).toBe(0);
  });

  it("A: +15 only when an absolute meets an affirmative statement", () => {
    const hit = features({ absolutes: { a: ["all evening"], b: [] }, negated: { a: false, b: false } });
    const both = features({ absolutes: { a: ["never"], b: ["never"] } });
    const denied = features({ absolutes: { a: ["never"], b: [] }, negated: { a: true, b: true } });
    expect(points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: 1, features: hit }), "A")).toBe(15);
    expect(points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: 1, features: both }), "A")).toBe(0);
    expect(points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: 1, features: denied }), "A")).toBe(0);
  });

  it("S: +10 at question similarity of 0.3 or more", () => {
    expect(points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: 1, features: features({ questionSimilarity: 0.3 }) }), "S")).toBe(10);
    expect(points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: 1, features: features({ questionSimilarity: 0.29 }) }), "S")).toBe(0);
  });

  it("T: +15 at 2x tolerance or more, +7 between 1x and 2x, 0 within", () => {
    const t = (gap: number) =>
      points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: 1, features: features({ timeGapMinutes: gap, toleranceMinutes: 30 }) }), "T");
    expect(t(90)).toBe(15);
    expect(t(60)).toBe(15);
    expect(t(45)).toBe(7);
    expect(t(30)).toBe(0);
  });

  it("H: -5 per hedge, capped at -20", () => {
    const h = (n: number) =>
      points(scoreConfidence({ type: "direct", matchRatioA: 1, matchRatioB: 1, features: features({ hedges: { a: Array(n).fill("maybe"), b: [] } }) }), "H");
    expect(h(0)).toBe(0);
    expect(h(2)).toBe(-10);
    expect(h(7)).toBe(-20);
  });

  it("P: -10 when scopes differ", () => {
    expect(points(scoreConfidence({ type: "inferential", matchRatioA: 1, matchRatioB: 1, features: features({ scope: { a: "premises", b: "area" } }) }), "P")).toBe(-10);
    expect(points(scoreConfidence({ type: "inferential", matchRatioA: 1, matchRatioB: 1, features: features({ scope: { a: "premises", b: null } }) }), "P")).toBe(0);
  });

  it("clamps to 5..95 and never reports 100", () => {
    const max = scoreConfidence({
      type: "direct",
      matchRatioA: 1,
      matchRatioB: 1,
      features: features({ absolutes: { a: ["never"], b: [] }, questionSimilarity: 1, timeGapMinutes: 200, toleranceMinutes: 10 }),
    });
    expect(max.confidence).toBe(95);
    const min = scoreConfidence({
      type: "inferential",
      matchRatioA: 0.9,
      matchRatioB: 0.9,
      features: features({ hedges: { a: Array(6).fill("maybe"), b: [] }, scope: { a: "premises", b: "area" } }),
    });
    expect(min.confidence).toBe(15);
  });

  it("reproduces the PRD worked example arithmetic (60+10+15+10-10 = 85)", () => {
    const r = scoreConfidence({
      type: "direct",
      matchRatioA: 1,
      matchRatioB: 1,
      features: features({ absolutes: { a: ["all evening"], b: [] }, questionSimilarity: 0.75, hedges: { a: [], b: ["i think", "maybe"] } }),
    });
    expect(r.confidence).toBe(85);
    expect(r.band).toBe("strong");
  });

  it("bands: 75+ strong, 50-74 moderate, below 50 weak", () => {
    expect(bandFor(75)).toBe("strong");
    expect(bandFor(74)).toBe("moderate");
    expect(bandFor(50)).toBe("moderate");
    expect(bandFor(49)).toBe("weak");
  });
});

describe("scoreSeverity", () => {
  it("high for key entities, then whereabouts; medium for time and people; low otherwise", () => {
    expect(scoreSeverity({ topic: "other", features: features({ keyEntities: ["Daniel Cho"] }), context: "" }).severity).toBe("high");
    expect(scoreSeverity({ topic: "location", features: features(), context: "Where were you on March 8th?" }).severity).toBe("high");
    expect(scoreSeverity({ topic: "other", features: features(), context: "Where were you that night?" }).severity).toBe("high");
    // A place claim without a date or time anchor is access, not an alibi.
    expect(scoreSeverity({ topic: "location", features: features(), context: "Have you been in the office? Never. I left them on her desk every Friday." })).toEqual({
      severity: "medium",
      reason: "Concerns access to a location",
    });
    expect(scoreSeverity({ topic: "time", features: features(), context: "" }).severity).toBe("medium");
    expect(scoreSeverity({ topic: "people", features: features(), context: "" }).severity).toBe("medium");
    expect(scoreSeverity({ topic: "objects", features: features(), context: "Do you own a car?" }).severity).toBe("low");
  });
});

describe("classify overrides", () => {
  const bridge = "A bridge sentence that is long enough.";

  it("forces a hedged time pair within tolerance to false positive ('around 8' vs '8:05')", () => {
    const c = classify({
      proposed: "direct",
      topic: "time",
      bridge,
      features: features({ timeGapMinutes: 5, toleranceMinutes: 30, hedges: { a: ["around"], b: [] } }),
    });
    expect(c.kind).toBe("dismissed");
    if (c.kind === "dismissed") expect(c.reason).toBe("within_tolerance");
  });

  it("promotes a same-question time conflict beyond tolerance to direct", () => {
    const c = classify({
      proposed: "inferential",
      topic: "time",
      bridge,
      features: features({ timeGapMinutes: 90, toleranceMinutes: 30, questionSimilarity: 1 }),
    });
    expect(c).toMatchObject({ kind: "finding", type: "direct" });
    expect(c.overrides[0].rule).toBe("same-question-time-conflict");
  });

  it("downgrades a direct pair across different scopes to inferential", () => {
    const c = classify({ proposed: "direct", topic: "location", bridge, features: features({ scope: { a: "premises", b: "area" } }) });
    expect(c).toMatchObject({ kind: "finding", type: "inferential" });
  });

  it("downgrades absolute-vs-hedged answers to different questions to inferential", () => {
    const c = classify({
      proposed: "direct",
      topic: "people",
      bridge,
      features: features({ absolutes: { a: ["alone"], b: [] }, hedges: { a: [], b: ["might"] }, questionSimilarity: 0.2 }),
    });
    expect(c).toMatchObject({ kind: "finding", type: "inferential" });
  });

  it("dismisses an inferential pair with no bridge", () => {
    const c = classify({ proposed: "inferential", topic: "other", bridge: "  ", features: features() });
    expect(c).toMatchObject({ kind: "dismissed", reason: "no_bridge" });
  });

  it("keeps a model false positive dismissed as compatible, with its rationale", () => {
    const c = classify({ proposed: "false_positive", topic: "people", bridge: "Both say he never met him in person.", features: features() });
    expect(c).toMatchObject({ kind: "dismissed", reason: "compatible", detail: "Both say he never met him in person." });
  });
});
