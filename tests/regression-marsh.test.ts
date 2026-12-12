/**
 * Second golden test, from a reviewer's live run on the Elena Marsh case.
 * That run promoted "didn't stop anywhere" vs "About 9:35" to an inferred
 * conflict on the word "anywhere" alone (with the model's own explanation
 * saying they do not conflict), showed the gas-station contradiction twice,
 * and listed seven dismissals where three are expected.
 *
 * Pinned down only what is certain: the stick-shift pair may be direct or
 * inferred, never dismissed; severities follow our rule.
 */
import { describe, expect, it } from "vitest";
import { MARSH_KEY } from "../eval/answer-keys";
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
  explanation = "x",
  bridge = "The same fact is at stake in both answers.",
): Candidate => ({ qa_id_1: a, qa_id_2: b, quote_1: q1, quote_2: q2, proposed_type: type, topic, bridge, explanation });

/** The pairs the reviewed run produced, plus the noise a full enumeration returns. */
const RUN: Candidate[] = [
  c("A-Q2", "B-Q2", "No, I didn't stop anywhere.", "Yes, at the gas station on Delta Street", "direct", "location"),
  c("A-Q5", "B-Q5", "No, I have never had a key to the Delta Street unit.", "I held a spare key to the Delta Street unit for a few months in 2021", "direct", "objects"),
  c("A-Q7", "B-Q7", "No, I switch it off at 9 every night, no exceptions.", "I texted my supervisor around 9:50 to say the report was finished.", "inferential", "time", "x", "If her phone was off from 9, she could not text at 9:50."),
  c("A-Q1", "B-Q2", "I drove straight home", "Yes, at the gas station on Delta Street", "direct", "location"),
  c("A-Q6", "B-Q6", "Three of us were there.", "It was just two of us.", "direct", "people"),
  // The bogus one: the model said compatible, and was right.
  c("A-Q2", "B-Q3", "No, I didn't stop anywhere.", "About 9:35", "false_positive", "time", "The home-arrival time does not conflict with whether she made a stop.", "Arriving at 9:35 says nothing about a stop."),
  c("A-Q8", "B-Q8", "I've never learned to drive stick.", "the old stick shift one.", "direct", "objects"),
  c("A-Q3", "B-Q3", "Around 9:30.", "About 9:35.", "false_positive", "time", "x", "Five minutes apart, both hedged."),
  c("A-Q1", "B-Q1", "until about 9", "a bit after 9", "false_positive", "time", "x", "Both approximate."),
  c("A-Q4", "B-Q4", "he was my supervisor for two years", "He supervised me for a couple of years.", "false_positive", "people", "x", "Two years is a couple of years."),
  // Noise from enumeration: related only loosely, or not at all.
  c("A-Q4", "B-Q7", "he was my supervisor for two years.", "I texted my supervisor around 9:50", "false_positive", "people", "x", "Unrelated."),
  c("A-Q9", "B-Q8", "One sister, Dana.", "I drove my brother's pickup a few times", "false_positive", "people", "x", "Unrelated."),
  c("A-Q1", "B-Q3", "I drove straight home.", "About 9:35.", "false_positive", "time", "x", "Compatible."),
  // Different questions, different events: arriving home vs leaving the office.
  c("A-Q3", "B-Q1", "Around 9:30.", "a bit after 9", "false_positive", "time", "x", "Different events."),
  // The same pair under two reasons: rule's tolerance and the model's "compatible".
  c("A-Q1", "B-Q1", "I was at the office until about 9", "I left the office a bit after 9", "false_positive", "other", "x", "Both say around nine."),
  // A different contradiction sharing B-Q8 with the stick-shift pair (one
  // sibling named, a brother mentioned later): it must not swallow it.
  c("A-Q9", "B-Q8", "One sister, Dana.", "I drove my brother's pickup a few times", "direct", "people", "x", "One sibling, a sister, leaves no brother."),
  // A pass that called a found claim compatible: the finding wins.
  c("A-Q2", "B-Q2", "No, I didn't stop anywhere.", "for about ten minutes", "false_positive", "location", "x", "Compatible."),
  // A pass that dismissed a pair another pass found: the finding wins.
  c("A-Q6", "B-Q6", "Three of us were there.", "It was just two of us.", "false_positive", "people", "x", "Counts vary."),
  // The same dismissed pair quoted a second way.
  c("A-Q3", "B-Q3", "Around 9:30", "About 9:35", "false_positive", "time", "x", "Five minutes apart."),
  c("A-Q2", "B-Q2", "No, I didn't stop anywhere.", "Yes, at the gas station on Delta Street", "direct", "location"),
];

const pair = (x: { a: { qaId: string }; b: { qaId: string } }) => `${x.a.qaId}/${x.b.qaId}`;

describe("Elena Marsh, replayed", async () => {
  const r: AnalysisResult = await runAnalysis(
    { a: MARSH_KEY.a, b: MARSH_KEY.b, keyEntities: MARSH_KEY.keyEntities },
    { mode: "live", options: { provider: replay(RUN), timeoutMs: 1000 } },
  );

  it("reads the witness and dates from comma captions", () => {
    expect(r.case.witness).toBe("Elena Marsh");
    expect(r.case.a.date).toBe("February 6, 2024");
    expect(r.case.b.date).toBe("August 20, 2024");
    expect(r.case.notes).toEqual([]);
  });

  it("shows stop, key, headcount, phone and stick shift as five separate findings", () => {
    const leads = r.findings.map(pair);
    for (const p of ["A-Q2/B-Q2", "A-Q5/B-Q5", "A-Q6/B-Q6", "A-Q7/B-Q7", "A-Q8/B-Q8"]) expect(leads).toContain(p);
    // The sibling pair, when a model proposes it, is its own finding: never folded into stick shift.
    expect(r.findings.find((f) => pair(f) === "A-Q8/B-Q8")?.support).toEqual([]);
  });

  it("gets the certain types right, and the arguable one within its set", () => {
    const type = (p: string) => r.findings.find((f) => pair(f) === p)?.type;
    expect(type("A-Q2/B-Q2")).toBe("direct");
    expect(type("A-Q5/B-Q5")).toBe("direct");
    expect(type("A-Q6/B-Q6")).toBe("direct");
    expect(type("A-Q7/B-Q7")).toBe("inferential");
    expect(["direct", "inferential"]).toContain(type("A-Q8/B-Q8"));
  });

  it("folds 'drove straight home' into the stop finding instead of a second card", () => {
    const stop = r.findings.find((f) => pair(f) === "A-Q2/B-Q2");
    expect(stop?.support.map(pair)).toEqual(["A-Q1/B-Q2"]);
  });

  it("never promotes 'didn't stop anywhere' vs 'About 9:35'", () => {
    const all = [...r.findings, ...r.findings.flatMap((f) => f.support)];
    expect(all.some((x) => pair(x) === "A-Q2/B-Q3")).toBe(false);
  });

  it("dismisses exactly the three expected pairs, and lists the rest as set aside", () => {
    const g = groupDismissals(r.dismissed);
    expect(g.audit.map(pair).sort()).toEqual(["A-Q1/B-Q1", "A-Q3/B-Q3", "A-Q4/B-Q4"]);
    // Nothing judged is hidden: the footer has no "not listed" count.
    expect(accountingLine(r.meta.accounting)).not.toMatch(/not listed/);
    // The bogus pair is visible as set aside, never as a finding.
    expect(g.setAside.map(pair)).toContain("A-Q2/B-Q3");
  });

  it("never lists Dana as a dismissed pair", () => {
    // Only a model that sees the sibling conflict can raise her, as a finding.
    expect(JSON.stringify(r.dismissed)).not.toMatch(/Dana/);
    const memo = buildMemo(r, { witness: r.case.witness, a: { date: r.case.a.date }, b: { date: r.case.b.date } });
    expect(memo.split("## Appendix")[1] ?? "").not.toMatch(/Dana/);
  });

  it("accounts for every candidate", () => {
    const a = r.meta.accounting;
    expect(a.findings + a.supporting + a.duplicates + a.dismissed + a.setAside + a.overCap + a.unrelated).toBe(a.candidates);
    expect(a.candidates).toBe(r.meta.candidates);
  });

  it("ranks the Delta Street findings high", () => {
    const sev = (p: string) => r.findings.find((f) => pair(f) === p)?.severity;
    expect(sev("A-Q2/B-Q2")).toBe("high");
    expect(sev("A-Q5/B-Q5")).toBe("high");
  });

  it("does not call the phone finding whereabouts: the place words are only in a question", () => {
    expect(r.findings.find((f) => pair(f) === "A-Q7/B-Q7")?.severityReason).not.toMatch(/whereabouts on the date/);
  });

  it("hedges more in the later deposition", () => {
    expect(r.hedgeDrift.b.perAnswer).toBeGreaterThan(r.hedgeDrift.a.perAnswer);
  });
});

describe("a promoted card never argues with its own label", async () => {
  it("replaces the model's 'compatible' explanation with the rule's, and keeps the model's view in the note", async () => {
    const r = await runAnalysis(
      {
        a: { witness: "", date: "", text: "Q: Did you speak to anyone that night?\nA: No, I was alone." },
        b: { witness: "", date: "", text: "Q: Did anyone see you that evening?\nA: My neighbor, Tom, might have seen me." },
        keyEntities: "",
      },
      {
        mode: "live",
        options: {
          provider: replay([
            c("A-Q1", "B-Q1", "No, I was alone.", "My neighbor, Tom, might have seen me.", "false_positive", "people",
              "Being seen by a neighbor does not conflict with being alone.", "Both can be true."),
          ]),
          timeoutMs: 1000,
        },
      },
    );
    const f = r.findings[0];
    expect(f.type).toBe("inferential");
    expect(f.explanation).not.toMatch(/does not conflict|both can be true/i);
    expect(f.bridge).toMatch(/My neighbor, Tom/);
    expect(f.bridge).toMatch(/I was alone/);
    expect(f.overrides[0].detail).toMatch(/model's reading was/);
  });
});
