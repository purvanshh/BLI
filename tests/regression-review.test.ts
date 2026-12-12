/**
 * Regression tests from the review of a live run on the assignment's
 * sample. That run printed the wrong witness and date, dismissed the
 * Hargrove pair as "different scope", ranked Cho medium, and showed no
 * inferred finding. Each test below pins one of those down.
 */
import { describe, expect, it } from "vitest";
import { runAnalysis } from "@/lib/analyze";
import type { Candidate } from "@/lib/domain/candidates";
import type { AnalysisResult } from "@/lib/domain/types";
import type { LlmProvider } from "@/lib/llm/provider";
import { buildMemo } from "@/lib/memo";
import { SAMPLE } from "@/lib/sample";

/** A provider that returns a fixed candidate list, as a recorded model reply. */
function replay(candidates: Candidate[]): LlmProvider {
  return {
    name: "openai",
    model: "gpt-5.4-mini",
    keyVar: "OPENAI_API_KEY",
    modelVar: "OPENAI_MODEL",
    complete: async () => ({ kind: "ok", text: JSON.stringify({ candidates }), model: "gpt-5.4-mini-2026-03-17" }),
  };
}

const c = (over: Partial<Candidate> & Pick<Candidate, "qa_id_1" | "qa_id_2" | "quote_1" | "quote_2">): Candidate => ({
  proposed_type: "direct",
  topic: "other",
  bridge: "The same fact is at stake in both answers.",
  explanation: "x",
  ...over,
});

/** The four candidates gpt-5.4-mini returned in the reviewed run. */
const REVIEWED_RUN: Candidate[] = [
  c({ qa_id_1: "A-Q1", qa_id_2: "B-Q1", quote_1: "I was at home all evening.", quote_2: "I think I went out briefly", topic: "location" }),
  c({ qa_id_1: "A-Q6", qa_id_2: "B-Q6", quote_1: "I'd never heard of him before this whole thing started.", quote_2: "I knew of him.", topic: "people" }),
  c({ qa_id_1: "A-Q3", qa_id_2: "B-Q4", quote_1: "Around 10, maybe 10:30.", quote_2: "Midnight maybe.", topic: "time" }),
  c({
    qa_id_1: "A-Q4",
    qa_id_2: "B-Q5",
    quote_1: "I don't even know where that is.",
    quote_2: "I've driven through that part of town.",
    proposed_type: "false_positive",
    topic: "location",
    bridge: "Driving through an area does not mean knowing where a specific warehouse is.",
  }),
];

async function run(candidates: Candidate[], form: { witness: string; date: string }, keyEntities = ""): Promise<AnalysisResult> {
  return runAnalysis(
    {
      a: { witness: SAMPLE.a.witness, date: SAMPLE.a.date, text: SAMPLE.a.text },
      b: { witness: form.witness, date: form.date, text: SAMPLE.b.text },
      keyEntities,
    },
    { mode: "live", options: { provider: replay(candidates), timeoutMs: 1000 } },
  );
}

const pairs = (r: AnalysisResult, type: string) =>
  r.findings.filter((f) => f.type === type).map((f) => `${f.a.qaId}/${f.b.qaId}`);

describe("the reviewed live run, replayed", async () => {
  const r = await run(REVIEWED_RUN, { witness: "Paul Sharma", date: "August 14, 2023" });

  it("takes the witness and date from the transcript's caption, not a stale form", () => {
    expect(r.case.witness).toBe("Marcus Webb");
    expect(r.case.b).toMatchObject({ witness: "Marcus Webb", date: "September 9, 2023", witnessFrom: "transcript", dateFrom: "transcript" });
    expect(r.case.notes.join(" ")).toMatch(/Paul Sharma/);
    expect(r.case.notes.join(" ")).toMatch(/August 14, 2023/);
  });

  it("prints the right witness and date in the memo", () => {
    const memo = buildMemo(r, { witness: r.case.witness, a: { date: r.case.a.date }, b: { date: r.case.b.date } });
    expect(memo).toMatch(/^# Cross-examination memo: Marcus Webb/);
    expect(memo).toContain("Sep 9, Q6");
    // The wrong values are never used as the witness, a citation or a session date...
    expect(memo).not.toMatch(/memo: Paul Sharma|Aug 14, Q|deposition of Aug/);
    // ...only quoted once, in the line that flags the mismatch.
    expect(memo).toMatch(/\*\*Check:\*\* Deposition B: the form said “Paul Sharma”/);
  });

  it("keeps the Hargrove pair as an inferred conflict with a bridge, scope costing 10 points", () => {
    const f = r.findings.find((x) => x.a.qaId === "A-Q4" && x.b.qaId === "B-Q5");
    expect(f?.type).toBe("inferential");
    expect(f?.bridge).toMatch(/area/);
    expect(f?.factors.find((x) => x.code === "P")?.points).toBe(-10);
    expect(f?.overrides.map((o) => o.rule)).toContain("denial-vs-admission");
    expect(r.dismissed.some((d) => d.a.qaId === "A-Q4")).toBe(false);
  });

  it("ranks Cho high even with the Key people field empty", () => {
    const cho = r.findings.find((x) => x.a.qaId === "A-Q6" && x.b.qaId === "B-Q6");
    expect(cho?.severity).toBe("high");
    expect(r.keyEntities.detected).toEqual(expect.arrayContaining(["Daniel Cho", "Hargrove Street"]));
  });

  it("shows pizza vs groceries as dismissed even though the model left it out", () => {
    const pizza = r.dismissed.find((d) => d.a.qaId === "A-Q1" && d.b.qaId === "B-Q1");
    expect(pizza).toMatchObject({ reason: "within_tolerance", origin: "time-check" });
  });

  it("states hedging drift without judging the witness", () => {
    expect(r.hedgeDrift.note).toMatch(/^Hedging rose from 3 hedges in 6 answers \(Mar 14, 2023\) to 8 hedges in 6 answers \(Sep 9, 2023\)\.$/);
  });
});

describe("the full sample, as the brief expects", async () => {
  // Every related pair proposed, with the two inferred ones labelled the
  // way gpt-5.4-mini labels them: as compatible. The rules must still
  // surface both as inferred conflicts.
  const FULL: Candidate[] = [
    ...REVIEWED_RUN,
    c({
      qa_id_1: "A-Q2",
      qa_id_2: "B-Q3",
      quote_1: "No, I was alone.",
      quote_2: "My neighbor, Tom, might have seen me.",
      proposed_type: "false_positive",
      topic: "people",
      bridge: "Being seen by a neighbor does not mean he was not alone.",
    }),
    c({
      qa_id_1: "A-Q1",
      qa_id_2: "B-Q1",
      quote_1: "I ordered pizza around 7pm",
      quote_2: "maybe around 7:30",
      proposed_type: "false_positive",
      topic: "time",
      bridge: "He may have ordered pizza and gone for groceries.",
    }),
    c({
      qa_id_1: "A-Q6",
      qa_id_2: "B-Q6",
      quote_1: "No.",
      quote_2: "I don't think I'd met him face to face.",
      proposed_type: "false_positive",
      topic: "people",
      bridge: "Both answers say he had not met Cho in person.",
    }),
  ];
  const r = await run(FULL, { witness: "", date: "" });

  it("finds at least two inferred conflicts: Hargrove and alone/Tom", () => {
    expect(pairs(r, "inferential")).toEqual(expect.arrayContaining(["A-Q4/B-Q5", "A-Q2/B-Q3"]));
  });

  it("keeps three direct findings and bedtime among them", () => {
    expect(pairs(r, "direct").sort()).toEqual(["A-Q1/B-Q1", "A-Q3/B-Q4", "A-Q6/B-Q6"]);
  });

  it("dismisses at least pizza/groceries and met-Cho, with reasons", () => {
    const d = r.dismissed.map((x) => `${x.a.qaId}/${x.b.qaId}:${x.reason}`);
    expect(d).toEqual(expect.arrayContaining(["A-Q1/B-Q1:within_tolerance", "A-Q6/B-Q6:compatible"]));
  });

  it("fills witness and date from the captions when the form is empty", () => {
    expect(r.case.a).toMatchObject({ witness: "Marcus Webb", date: "March 14, 2023" });
    expect(r.case.b).toMatchObject({ witness: "Marcus Webb", date: "September 9, 2023" });
    expect(r.case.notes).toEqual([]);
  });

  it("ranks Cho and Hargrove high, alone/Tom medium", () => {
    const sev = (a: string, b: string) => r.findings.find((f) => f.a.qaId === a && f.b.qaId === b)?.severity;
    expect(sev("A-Q6", "B-Q6")).toBe("high");
    expect(sev("A-Q4", "B-Q5")).toBe("high");
    expect(sev("A-Q2", "B-Q3")).toBe("medium");
  });
});

describe("the denial rule does not over-reach", async () => {
  it("leaves a plain denial against a same-scope admission to the model (no key vs borrowed key)", async () => {
    const r = await runAnalysis(
      {
        a: { witness: "", date: "", text: "Q: Do you have a key to the records room?\nA: No. Only the managers have keys." },
        b: { witness: "", date: "", text: "Q: How did you get into the records room?\nA: I borrowed Linda's key." },
        keyEntities: "",
      },
      {
        mode: "live",
        options: {
          provider: replay([
            c({
              qa_id_1: "A-Q1",
              qa_id_2: "B-Q1",
              quote_1: "No. Only the managers have keys.",
              quote_2: "I borrowed Linda's key.",
              proposed_type: "false_positive",
              topic: "objects",
              bridge: "Not owning a key is compatible with borrowing one.",
            }),
          ]),
          timeoutMs: 1000,
        },
      },
    );
    expect(r.findings).toHaveLength(0);
    expect(r.dismissed[0].reason).toBe("compatible");
  });

  it("does not treat an affirmative universal (\"the whole meeting\") as a denial", async () => {
    const r = await runAnalysis(
      {
        a: { witness: "", date: "", text: "Q: Were you at the June 10th planning meeting?\nA: Yes, I attended the whole meeting." },
        b: { witness: "", date: "", text: "Q: When did you leave work on June 12th?\nA: Around 6:05, I think." },
        keyEntities: "",
      },
      {
        mode: "live",
        options: {
          provider: replay([
            c({
              qa_id_1: "A-Q1",
              qa_id_2: "B-Q1",
              quote_1: "Yes, I attended the whole meeting.",
              quote_2: "Around 6:05, I think.",
              proposed_type: "false_positive",
              topic: "other",
              bridge: "Different days and events.",
            }),
          ]),
          timeoutMs: 1000,
        },
      },
    );
    expect(r.findings).toHaveLength(0);
  });

  it("does not pair an absolute with an unrelated admission", async () => {
    const r = await run(
      [
        c({
          qa_id_1: "A-Q4",
          qa_id_2: "B-Q6",
          quote_1: "No, never.",
          quote_2: "I knew of him.",
          proposed_type: "false_positive",
          topic: "other",
          bridge: "Different subjects.",
        }),
      ],
      { witness: "", date: "" },
    );
    expect(r.findings.filter((f) => f.a.qaId === "A-Q4" && f.b.qaId === "B-Q6")).toHaveLength(0);
  });
});
