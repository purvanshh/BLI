import { describe, expect, it } from "vitest";
import { parseTranscript } from "@/lib/pipeline/parse";
import { MATCH_THRESHOLD, matchQuote, verifyQuote } from "@/lib/pipeline/verify";
import { SAMPLE_A } from "@/lib/sample";

const answer = "I was at home all evening. I ordered pizza around 7pm and watched TV.";

describe("matchQuote", () => {
  it("scores an exact substring as 1 and returns its character span", () => {
    const m = matchQuote("I ordered pizza around 7pm", answer);
    expect(m.ratio).toBe(1);
    expect(answer.slice(m.span!.start, m.span!.end)).toBe("I ordered pizza around 7pm");
  });

  it("ignores case, punctuation and typographic quotes", () => {
    expect(matchQuote("i WAS at home, all evening!", answer).ratio).toBe(1);
    expect(matchQuote("I didn’t say", "I didn't say I'd never been there").ratio).toBe(1);
  });

  it("tolerates one dropped word in a long quote but not a paraphrase", () => {
    const long = "I think I went out briefly to get some groceries, maybe around 7:30, but came right back.";
    expect(matchQuote("I think I went out briefly to get groceries, maybe around 7:30, but came right back", long).ratio).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    expect(matchQuote("I never left the house that night", answer).ratio).toBeLessThan(MATCH_THRESHOLD);
  });

  it("verifies each fragment of an ellipsis quote", () => {
    const m = matchQuote("I was at home ... watched TV", answer);
    expect(m.ratio).toBe(1);
  });

  it("returns 0 for empty input", () => {
    expect(matchQuote("", answer).ratio).toBe(0);
    expect(matchQuote("hello", "").ratio).toBe(0);
  });
});

describe("verifyQuote", () => {
  const pairs = parseTranscript(SAMPLE_A, "A").pairs;

  it("accepts a quote found in the cited answer", () => {
    const v = verifyQuote("No, never.", "A-Q4", pairs);
    expect(v.ok).toBe(true);
    expect(v.citation).toMatchObject({ qaId: "A-Q4", number: 4, matchRatio: 1 });
    expect(v.citation.correctedFrom).toBeUndefined();
  });

  it("re-cites a real quote attributed to the wrong question", () => {
    const v = verifyQuote("No, I was alone.", "A-Q1", pairs);
    expect(v.ok).toBe(true);
    expect(v.citation).toMatchObject({ qaId: "A-Q2", correctedFrom: "A-Q1" });
  });

  it("rejects a quote that is not in the transcript (the 'no mention of wife' class)", () => {
    const v = verifyQuote("I did not mention my wife", "A-Q2", pairs);
    expect(v.ok).toBe(false);
    expect(v.citation.span).toBeNull();
  });

  it("never verifies against the question text", () => {
    const v = verifyQuote("Have you ever been to the Hargrove Street warehouse?", "A-Q4", pairs);
    expect(v.ok).toBe(false);
  });

  it("rejects an unknown id with an invented quote", () => {
    expect(verifyQuote("anything at all", "A-Q99", pairs).ok).toBe(false);
  });
});
