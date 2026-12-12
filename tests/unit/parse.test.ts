import { describe, expect, it } from "vitest";
import { parseTranscript, readCaption } from "@/lib/pipeline/parse";
import { SAMPLE_A, SAMPLE_B } from "@/lib/sample";

describe("parseTranscript", () => {
  it("parses the sample into six numbered pairs per deposition", () => {
    const a = parseTranscript(SAMPLE_A, "A");
    const b = parseTranscript(SAMPLE_B, "B");
    expect(a.pairs.map((p) => p.id)).toEqual(["A-Q1", "A-Q2", "A-Q3", "A-Q4", "A-Q5", "A-Q6"]);
    expect(b.pairs).toHaveLength(6);
    expect(a.pairs[3].question).toBe("Have you ever been to the Hargrove Street warehouse?");
    expect(a.pairs[3].answer).toBe("No, never. I don't even know where that is.");
    expect(a.header).toContain("Marcus Webb");
    expect(a.warnings).toEqual([]);
  });

  it("joins continuation lines and accepts Q./A. and QUESTION:/ANSWER: markers", () => {
    const t = parseTranscript(
      "Q. Where were you\non the night in question?\nA. At home.\nI stayed in.\nQUESTION: Alone?\nANSWER: Yes.",
      "A",
    );
    expect(t.pairs).toHaveLength(2);
    expect(t.pairs[0].question).toBe("Where were you on the night in question?");
    expect(t.pairs[0].answer).toBe("At home. I stayed in.");
    expect(t.pairs[1]).toMatchObject({ id: "A-Q2", question: "Alone?", answer: "Yes." });
  });

  it("keeps original question numbers when a question is unanswered, and warns", () => {
    const t = parseTranscript("Q: One?\nQ: Two?\nA: Answer two.", "B");
    expect(t.pairs).toEqual([{ id: "B-Q2", side: "B", number: 2, question: "Two?", answer: "Answer two." }]);
    expect(t.warnings[0]).toMatch(/1 question has no answer/);
  });

  it("returns zero pairs for text without Q/A markers", () => {
    const t = parseTranscript("This is a summary of the testimony, not a transcript.", "A");
    expect(t.pairs).toHaveLength(0);
  });

  it("ignores answers before any question", () => {
    const t = parseTranscript("A: stray\nQ: Real?\nA: Yes.", "A");
    expect(t.pairs).toHaveLength(1);
    expect(t.warnings[0]).toMatch(/1 answer appeared before any question/);
  });

  it("handles Windows line endings and curly quotes", () => {
    const t = parseTranscript("Q: Did you go?\r\nA: I didn’t.\r\n", "A");
    expect(t.pairs[0].answer).toBe("I didn't.");
  });
});

describe("readCaption", () => {
  it("reads witness and date from a standard caption", () => {
    expect(readCaption("Deposition of Marcus Webb — March 14, 2023")).toEqual({
      witness: "Marcus Webb",
      date: "March 14, 2023",
    });
  });
  it("cuts the name at the date in comma and dash captions", () => {
    expect(readCaption("Deposition of Elena Marsh, February 6, 2024")).toEqual({ witness: "Elena Marsh", date: "February 6, 2024" });
    expect(readCaption("Deposition of Ana Ruiz - 2024-08-20")).toEqual({ witness: "Ana Ruiz", date: "2024-08-20" });
    expect(readCaption("Deposition of Ana Ruiz taken on 03/14/2023")).toEqual({ witness: "Ana Ruiz", date: "03/14/2023" });
    expect(readCaption("Deposition of Ana Ruiz")).toEqual({ witness: "Ana Ruiz", date: null });
  });
  it("returns nulls when there is no caption", () => {
    expect(readCaption("")).toEqual({ witness: null, date: null });
  });
});
