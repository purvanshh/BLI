/**
 * Fourth golden test: five reviewer datasets, run blind first. These replay
 * the model output that failed on the blind runs:
 * - the model called three cross-question pairs "direct" where linking them
 *   takes an assumption (hospital, signing authority, looking up);
 * - a genuine supporting pair ("Detroit ... not once") was set aside;
 * - "6:40" vs "Around 6:30" was set aside as a repeated answer.
 * The negative control must produce no finding at all.
 */
import { describe, expect, it } from "vitest";
import { CONTROL_KEY, CRASH_KEY, ENTANGLED_KEY, FINANCE_KEY, HOSPITAL_KEY } from "../eval/reviewer-datasets";
import type { AnswerKey } from "../eval/answer-keys";
import { runAnalysis } from "@/lib/analyze";
import type { Candidate } from "@/lib/domain/candidates";
import type { LlmProvider } from "@/lib/llm/provider";
import { accountingLine, groupDismissals } from "@/lib/memo";

const replay = (candidates: Candidate[]): LlmProvider => ({
  name: "openai",
  model: "gpt-5.4-mini",
  keyVar: "OPENAI_API_KEY",
  modelVar: "OPENAI_MODEL",
  complete: async () => ({ kind: "ok", text: JSON.stringify({ candidates }), model: "gpt-5.4-mini-2026-03-17" }),
});

const c = (a: string, b: string, q1: string, q2: string, type: Candidate["proposed_type"], topic: Candidate["topic"], bridge = "The same fact is at stake."): Candidate => ({
  qa_id_1: a, qa_id_2: b, quote_1: q1, quote_2: q2, proposed_type: type, topic, bridge, explanation: "x",
});

const run = (key: AnswerKey, candidates: Candidate[]) =>
  runAnalysis({ a: key.a, b: key.b, keyEntities: key.keyEntities }, { mode: "live", options: { provider: replay(candidates), timeoutMs: 1000 } });

const pair = (x: { a: { qaId: string }; b: { qaId: string } }) => `${x.a.qaId}/${x.b.qaId}`;
const typeOf = (r: Awaited<ReturnType<typeof run>>, p: string) => r.findings.find((f) => pair(f) === p)?.type;

describe("cross-question pairs the model called direct", () => {
  it("hospital: 'No, I was not' (inside after 6pm) vs signing at the nurses' station is inferred, with a bridge citing both", async () => {
    const r = await run(HOSPITAL_KEY, [
      c("A-Q1", "B-Q1", "No, I never treated Mr. Rao.", "I treated him for two days before he was discharged.", "direct", "people"),
      c("A-Q4", "B-Q4", "No, I was not.", "I signed it at the nurses' station at 11:15 that night.", "direct", "location"),
    ]);
    expect(typeOf(r, "A-Q1/B-Q1")).toBe("direct");
    const f = r.findings.find((x) => pair(x) === "A-Q4/B-Q4");
    expect(f?.type).toBe("inferential");
    expect(f?.bridge).toMatch(/nurses' station/);
    expect(f?.bridge).toMatch(/inside the hospital after 6pm/);
    expect(r.case.witness).toBe("Dr. Anita Kapoor");
  });

  it("finance: 'no signing authority' vs 'approved it myself using my token' is inferred", async () => {
    const r = await run(FINANCE_KEY, [
      c("A-Q1", "B-Q1", "No, never.", "I owned a ten percent stake from 2019 to 2022.", "direct", "objects"),
      c("A-Q2", "B-Q2", "No, I have no signing authority.", "I approved it myself using my token.", "direct", "other"),
    ]);
    expect(typeOf(r, "A-Q1/B-Q1")).toBe("direct");
    expect(r.findings.find((f) => pair(f) === "A-Q1/B-Q1")?.severity).toBe("high");
    expect(typeOf(r, "A-Q2/B-Q2")).toBe("inferential");
  });

  it("crash: 'never looked up' vs 'saw his face ... before the impact' is inferred; 'Green' vs 'Red' stays direct", async () => {
    const r = await run(CRASH_KEY, [
      c("A-Q1", "B-Q1", "Green.", "Red.", "direct", "other"),
      c("A-Q2", "B-Q2", "I was looking down the entire time and never looked up until after the impact.",
        "I saw his face clearly through the windshield as the truck entered the intersection, before the impact.", "direct", "people"),
    ]);
    expect(typeOf(r, "A-Q1/B-Q1")).toBe("direct");
    expect(r.findings.find((f) => pair(f) === "A-Q1/B-Q1")?.severity).toBe("high");
    expect(typeOf(r, "A-Q2/B-Q2")).toBe("inferential");
    expect(r.findings.find((f) => pair(f) === "A-Q2/B-Q2")?.severityReason).not.toMatch(/contact/);
  });
});

describe("entangled facts", async () => {
  const r = await run(ENTANGLED_KEY, [
    c("A-Q1", "B-Q1", "In Chicago the entire week.", "I was in Chicago on Monday, drove to Detroit on Tuesday morning, and came back Tuesday night.", "direct", "location"),
    c("A-Q2", "B-Q1", "No, not once.", "drove to Detroit on Tuesday morning", "direct", "location"),
    c("A-Q6", "B-Q5", "No, never.", "I received a written warning in 2021.", "direct", "other"),
    c("A-Q3", "B-Q2", "I couldn't lift anything.", "I carried both boxes out to the car myself.", "inferential", "other",
      "Carrying both boxes requires being able to lift them."),
    c("A-Q4", "B-Q3", "6:40 in the morning.", "Around 6:30 in the morning.", "false_positive", "time", "Ten minutes apart."),
    c("A-Q5", "B-Q4", "Once, at a conference.", "We met at the conference, and I also spoke to him on the phone twice.", "false_positive", "people", "Both say they met once, at the conference."),
    c("A-Q7", "B-Q5", "A daughter.", "I received a written warning in 2021.", "false_positive", "people", "Unrelated."),
  ]);

  it("attaches 'Detroit ... not once' to the location card as genuine evidence", () => {
    const loc = r.findings.find((f) => pair(f) === "A-Q1/B-Q1");
    expect(loc?.type).toBe("direct");
    expect(loc?.severity).toBe("high");
    expect(loc?.support.map(pair)).toEqual(["A-Q2/B-Q1"]);
  });

  it("finds discipline direct and the cast inferred", () => {
    expect(typeOf(r, "A-Q6/B-Q5")).toBe("direct");
    expect(typeOf(r, "A-Q3/B-Q2")).toBe("inferential");
    expect(r.findings).toHaveLength(3);
  });

  it("dismisses 6:40 vs 6:30 as within tolerance, not as a repeated answer, and the conference pair as compatible", () => {
    const audit = groupDismissals(r.dismissed).audit;
    expect(audit.map((d) => `${pair(d)}:${d.reason}`).sort()).toEqual(["A-Q4/B-Q3:within_tolerance", "A-Q5/B-Q4:compatible"]);
  });

  it("never shows the daughter, and hides nothing judged", () => {
    expect(JSON.stringify({ f: r.findings, d: r.dismissed })).not.toMatch(/daughter/i);
    expect(accountingLine(r.meta.accounting)).not.toMatch(/not listed/);
  });
});

describe("negative control", () => {
  it("finds no contradiction and dismisses 7pm vs 7:10 within tolerance", async () => {
    const r = await run(CONTROL_KEY, [
      c("A-Q1", "B-Q1", "At Brightline Software in Pune.", "I was a senior engineer at Brightline Software, based in the Pune office", "false_positive", "location", "Same employer and city."),
      c("A-Q2", "B-Q2", "Around 7pm.", "Probably about 7:10.", "false_positive", "time", "Ten minutes apart."),
      c("A-Q3", "B-Q3", "Yes, I was there.", "Yes, I sat near the front and took notes.", "false_positive", "location", "Both say he attended."),
      c("A-Q4", "B-Q4", "Four.", "Four direct reports.", "false_positive", "people", "Same count."),
      c("A-Q5", "B-Q5", "Yes, on the Monday.", "By email, I think it arrived on the Monday morning.", "false_positive", "time", "Same day and medium."),
      c("A-Q6", "B-Q6", "Yes, a blue hatchback.", "I drive a hatchback, it's blue.", "false_positive", "objects", "Same car."),
    ]);
    expect(r.findings).toEqual([]);
    expect(groupDismissals(r.dismissed).audit.map((d) => `${pair(d)}:${d.reason}`)).toContain("A-Q2/B-Q2:within_tolerance");
  });
});
