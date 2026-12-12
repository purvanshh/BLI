/**
 * Third golden test, from a reviewer's live run on the Tomas Reyes case.
 * That run attached two non-conflicting pairs as "supporting evidence"
 * under High-confidence findings, gave the office finding a false
 * "whereabouts on the date in question" reason, and hid one dismissal.
 */
import { describe, expect, it } from "vitest";
import { REYES_KEY } from "../eval/answer-keys";
import { runAnalysis } from "@/lib/analyze";
import type { Candidate } from "@/lib/domain/candidates";
import type { AnalysisResult } from "@/lib/domain/types";
import type { LlmProvider } from "@/lib/llm/provider";
import { accountingLine, buildMemo, groupDismissals } from "@/lib/memo";

const replay = (candidates: Candidate[]): LlmProvider => ({
  name: "openai",
  model: "gpt-5.4-mini",
  keyVar: "OPENAI_API_KEY",
  modelVar: "OPENAI_MODEL",
  complete: async () => ({ kind: "ok", text: JSON.stringify({ candidates }), model: "gpt-5.4-mini-2026-03-17" }),
});

const c = (
  a: string,
  b: string,
  q1: string,
  q2: string,
  type: Candidate["proposed_type"],
  topic: Candidate["topic"],
  bridge = "The same fact is at stake in both answers.",
): Candidate => ({ qa_id_1: a, qa_id_2: b, quote_1: q1, quote_2: q2, proposed_type: type, topic, bridge, explanation: "x" });

/** The reviewed run's pairs, including the two bad "supporting" ones, plus noise. */
const RUN: Candidate[] = [
  c("A-Q4", "B-Q4", "No, I've never met her or spoken to her.", "She is the regional manager. I spoke to her at the holiday party and on the phone twice.", "direct", "people"),
  c("A-Q4", "B-Q5", "No, I've never met her or spoken to her.", "I left them on her desk every Friday.", "direct", "people"),
  c("A-Q2", "B-Q2", "No, I never left the depot that afternoon.", "I walked to the corner store for water", "direct", "location"),
  c("A-Q1", "B-Q2", "I was at the depot from 1 until about 5", "I walked to the corner store for water", "direct", "location"),
  c("A-Q2", "B-Q1", "I never left the depot that afternoon.", "worked the dock until roughly five.", "direct", "location"),
  c("A-Q5", "B-Q5", "No, never. I've never set foot in there.", "I left them on her desk every Friday.", "inferential", "location",
    "If he left papers on the manager's desk every Friday, he had to enter the manager's office."),
  c("A-Q1", "B-Q1", "I was at the depot from 1 until about 5", "I got to the depot around quarter past one and worked the dock until roughly five.", "false_positive", "location", "Same hours, loosely stated."),
  c("A-Q3", "B-Q3", "Exactly $400.", "I counted four hundred dollars.", "false_positive", "objects", "Both give the same cash amount, just with different wording."),
  c("A-Q6", "B-Q6", "About ten.", "Nine or ten, I didn't keep count.", "false_positive", "other", "Both describe the same approximate number of deliveries."),
  c("A-Q7", "B-Q7", "Around 4:30.", "Just before 4:45, I think.", "false_positive", "time", "Fifteen minutes apart."),
  // Seen live: the same bad pairing quoted so both sides mention "depot".
  c("A-Q2", "B-Q1", "No, I never left the depot that afternoon.", "I got to the depot around quarter past one and worked the dock until roughly five.", "direct", "location"),
  // Seen live: the same hours, called "direct" under a location topic.
  c("A-Q1", "B-Q1", "I was at the depot from 1 until about 5", "I got to the depot around quarter past one and worked the dock until roughly five.", "direct", "location"),
  // Noise: the sons have nothing to meet in Deposition B.
  c("A-Q8", "B-Q6", "Two sons.", "Nine or ten, I didn't keep count.", "false_positive", "people", "Unrelated."),
];

const pair = (x: { a: { qaId: string }; b: { qaId: string } }) => `${x.a.qaId}/${x.b.qaId}`;

describe("Tomas Reyes, replayed", async () => {
  const r: AnalysisResult = await runAnalysis(
    { a: REYES_KEY.a, b: REYES_KEY.b, keyEntities: REYES_KEY.keyEntities },
    { mode: "live", options: { provider: replay(RUN), timeoutMs: 1000 } },
  );
  const find = (p: string) => r.findings.find((f) => pair(f) === p);

  it("reads the witness and dates", () => {
    expect(r.case.witness).toBe("Tomas Reyes");
    expect([r.case.a.date, r.case.b.date]).toEqual(["April 3, 2024", "September 17, 2024"]);
  });

  it("shows the depot and Helen findings as direct and High", () => {
    expect(find("A-Q2/B-Q2")).toMatchObject({ type: "direct", severity: "high" });
    expect(find("A-Q4/B-Q4")).toMatchObject({ type: "direct", severity: "high" });
  });

  it("keeps the office pair as a finding, below the same-question findings in confidence", () => {
    const office = find("A-Q5/B-Q5");
    expect(office && ["inferential", "direct"]).toContain(office?.type);
    expect(office!.confidence).toBeLessThan(find("A-Q2/B-Q2")!.confidence);
    expect(office!.confidence).toBeLessThan(find("A-Q4/B-Q4")!.confidence);
  });

  it("gives the office finding a true severity reason: no date in question, so not whereabouts", () => {
    expect(find("A-Q5/B-Q5")?.severityReason).not.toMatch(/whereabouts/);
    expect(find("A-Q5/B-Q5")?.severityReason).toBe("Concerns access to a location");
    expect(find("A-Q2/B-Q2")?.severityReason).toMatch(/whereabouts on the date in question/);
  });

  it("never attaches a pair that does not conflict on its own as supporting evidence", () => {
    const attached = r.findings.flatMap((f) => f.support.map(pair));
    expect(attached).not.toContain("A-Q4/B-Q5");
    expect(attached).not.toContain("A-Q2/B-Q1");
    expect(find("A-Q4/B-Q4")?.support).toEqual([]);
    // The same-question pair leads the depot card.
    expect(r.findings.map(pair)).toContain("A-Q2/B-Q2");
    expect(r.findings.map(pair)).not.toContain("A-Q1/B-Q2");
    // Same event, times within tolerance: never a finding, whatever the model said.
    expect(r.findings.map(pair)).not.toContain("A-Q1/B-Q1");
    // Those two pairs are listed, with the reason, not hidden.
    const weak = r.dismissed.filter((d) => d.reason === "weak_support").map(pair);
    expect(weak).toEqual(expect.arrayContaining(["A-Q4/B-Q5", "A-Q2/B-Q1"]));
  });

  it("dismisses exactly the four expected pairs, with the time reasons stated", () => {
    const audit = groupDismissals(r.dismissed).audit;
    expect(audit.map(pair).sort()).toEqual(["A-Q1/B-Q1", "A-Q3/B-Q3", "A-Q6/B-Q6", "A-Q7/B-Q7"]);
    expect(audit.find((d) => pair(d) === "A-Q1/B-Q1")?.reason).toBe("within_tolerance");
    expect(audit.find((d) => pair(d) === "A-Q7/B-Q7")?.reason).toBe("within_tolerance");
  });

  it("hides nothing that was judged", () => {
    expect(accountingLine(r.meta.accounting)).not.toMatch(/not listed/);
    const a = r.meta.accounting;
    expect(a.findings + a.supporting + a.duplicates + a.dismissed + a.setAside + a.overCap + a.unrelated).toBe(a.candidates);
  });

  it("never mentions the sons", () => {
    expect(JSON.stringify({ f: r.findings, d: r.dismissed })).not.toMatch(/sons/i);
    const memo = buildMemo(r, { witness: r.case.witness, a: { date: r.case.a.date }, b: { date: r.case.b.date } });
    expect(memo).not.toMatch(/Two sons/);
  });

  it("does not read the delivery count as a clock time", () => {
    expect(groupDismissals(r.dismissed).audit.find((d) => pair(d) === "A-Q6/B-Q6")?.reason).toBe("compatible");
  });
});
