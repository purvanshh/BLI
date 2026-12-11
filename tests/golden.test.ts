/**
 * Golden test: the recorded step-2 response for the sample transcripts,
 * run through steps 3-7, must reproduce the answer key exactly - types,
 * severities and confidence bands.
 */
import { describe, expect, it } from "vitest";
import { SAMPLE_KEY } from "../eval/answer-keys";
import { loadDemoCandidates, runAnalysis } from "@/lib/analyze";

describe("golden: sample transcripts through the deterministic pipeline", async () => {
  const result = await runAnalysis(
    { a: SAMPLE_KEY.a, b: SAMPLE_KEY.b, keyEntities: SAMPLE_KEY.keyEntities },
    { mode: "demo" },
  );
  const findingFor = (a: string, b: string, type: string) =>
    result.findings.find((f) => f.a.qaId === a && f.b.qaId === b && f.type === type);

  it("produces exactly the five shown findings in the key", () => {
    expect(result.findings).toHaveLength(5);
    expect(result.findings.filter((f) => f.type === "direct")).toHaveLength(3);
    expect(result.findings.filter((f) => f.type === "inferential")).toHaveLength(2);
  });

  for (const item of SAMPLE_KEY.items.filter((i) => i.type !== "false_positive")) {
    it(`${item.a} / ${item.b}: ${item.note}`, () => {
      const f = findingFor(item.a, item.b, item.type);
      expect(f, `missing ${item.type} finding`).toBeDefined();
      expect(f!.severity).toBe(item.severity);
      expect(item.bands).toContain(f!.band);
      // Every number decomposes into named factors that sum to it (before clamping).
      const sum = f!.factors.reduce((s, x) => s + x.points, 0);
      expect(Math.max(5, Math.min(95, sum))).toBe(f!.confidence);
      expect(f!.confidence).toBeLessThan(100);
    });
  }

  it("dismisses both answer-key false positives with reasons", () => {
    const fps = result.dismissed.filter((d) => d.reason !== "quote_not_found");
    expect(fps.map((d) => `${d.a.qaId}/${d.b.qaId}`).sort()).toEqual(["A-Q1/B-Q1", "A-Q6/B-Q6"]);
    const pizza = fps.find((d) => d.a.qaId === "A-Q1")!;
    expect(pizza.reason).toBe("within_tolerance");
    expect(fps.find((d) => d.a.qaId === "A-Q6")!.reason).toBe("compatible");
  });

  it("rejects the paraphrased quote before scoring", () => {
    const rejected = result.dismissed.filter((d) => d.reason === "quote_not_found");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].a.quote).toMatch(/never left the house/);
  });

  it("never surfaces the wife, the Honda Civic or 'almost a year ago' as anything", () => {
    const all = [...result.findings, ...result.dismissed];
    const text = all.map((x) => `${x.a.quote} ${x.b.quote}`).join(" ").toLowerCase();
    expect(text).not.toMatch(/portland|wife|civic|almost a year/);
    expect(all.some((x) => x.a.qaId === "A-Q5")).toBe(false);
  });

  it("applies the documented overrides to the model's three mistakes", () => {
    expect(findingFor("A-Q3", "B-Q4", "direct")!.overrides.map((o) => o.rule)).toEqual(["same-question-time-conflict"]);
    expect(findingFor("A-Q4", "B-Q5", "inferential")!.overrides.map((o) => o.rule)).toEqual(["scope-shift"]);
  });

  it("sorts by severity, then confidence", () => {
    const rank = { high: 3, medium: 2, low: 1 } as const;
    for (let i = 1; i < result.findings.length; i++) {
      const prev = result.findings[i - 1];
      const cur = result.findings[i];
      expect(rank[prev.severity] > rank[cur.severity] || (prev.severity === cur.severity && prev.confidence >= cur.confidence)).toBe(true);
    }
  });

  it("reports hedging drift upward", () => {
    expect(result.hedgeDrift.direction).toBe("up");
    expect(result.hedgeDrift.b.hedges).toBeGreaterThanOrEqual(8);
    expect(result.hedgeDrift.note).toMatch(/Hedging rose/);
  });

  it("the bundled fixture validates against the candidate schema", () => {
    expect(loadDemoCandidates().length).toBeGreaterThan(0);
  });
});
