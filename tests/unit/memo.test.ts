import { describe, expect, it } from "vitest";
import { runAnalysis } from "@/lib/analyze";
import { citationLabel, depositionLabel, shortDate } from "@/lib/domain/labels";
import { buildMemo } from "@/lib/memo";
import { SAMPLE } from "@/lib/sample";

describe("labels", () => {
  it("shortens dates and builds citations", () => {
    expect(shortDate("March 14, 2023")).toBe("Mar 14, 2023");
    expect(shortDate("2023-09-09")).toBe("Sep 9, 2023");
    expect(shortDate("spring session")).toBe("spring session");
    expect(citationLabel("A", "March 14, 2023", 6)).toBe("Mar 14, Q6");
    expect(depositionLabel("B", "")).toBe("Deposition B");
  });
});

describe("buildMemo", () => {
  it("cites both sides of every finding and lists dismissed candidates", async () => {
    const result = await runAnalysis({ a: { ...SAMPLE.a }, b: { ...SAMPLE.b }, keyEntities: SAMPLE.keyEntities }, { mode: "demo" });
    const memo = buildMemo(result, { witness: "Marcus Webb", a: { date: SAMPLE.a.date }, b: { date: SAMPLE.b.date } });
    expect(memo).toMatch(/^# Cross-examination memo: Marcus Webb/);
    expect(memo).toContain('**Mar 14, Q6:** "I\'d never heard of him before this whole thing started."');
    expect(memo).toContain("**Sep 9, Q6:**");
    expect(memo).toContain("*Bridging assumption:*");
    expect(memo).toContain("## Appendix: dismissed candidates");
    // The paraphrased quote is listed as rejected, not as an audited dismissal.
    expect(memo).toContain("3 direct contradictions, 2 inferred conflicts, 2 candidates dismissed");
    expect((memo.match(/^## \d\./gm) ?? []).length).toBe(5);
  });
});
