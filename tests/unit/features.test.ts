import { describe, expect, it } from "vitest";
import {
  countHedges,
  detectScope,
  findAbsolutes,
  isNegated,
  mentionsEntity,
  parseKeyEntities,
  questionSimilarity,
} from "@/lib/pipeline/features";
import { describeGap, extractTimes, minTimeGap, timeTolerance } from "@/lib/pipeline/times";
import type { QAPair } from "@/lib/domain/types";

const qa = (question: string): QAPair => ({ id: "A-Q1", side: "A", number: 1, question, answer: "" });

describe("times", () => {
  it("extracts clock times and cued bare hours, not dates", () => {
    expect(extractTimes("Around 10, maybe 10:30.").map((t) => t.text)).toEqual(["Around 10", "10:30"]);
    expect(extractTimes("I ordered pizza around 7pm").map((t) => t.text)).toEqual(["7pm"]);
    expect(extractTimes("It was late. Midnight maybe.").map((t) => t.minutes)).toEqual([[0]]);
    expect(extractTimes("on the evening of November 3rd")).toEqual([]);
    expect(extractTimes("I had 3 beers")).toEqual([]);
  });

  it("computes the most charitable gap across the 12-hour ambiguity and midnight", () => {
    const sleepA = extractTimes("Around 10, maybe 10:30.");
    const sleepB = extractTimes("Midnight maybe.");
    expect(minTimeGap(sleepA, sleepB)).toBe(90);
    expect(minTimeGap(extractTimes("around 7pm"), extractTimes("maybe around 7:30"))).toBe(30);
    expect(minTimeGap(extractTimes("around 8"), extractTimes("8:05"))).toBe(5);
    expect(minTimeGap(extractTimes("11:50pm"), extractTimes("12:10am"))).toBe(20);
    expect(minTimeGap([], extractTimes("7pm"))).toBeNull();
  });

  it("uses 10 minutes for exact times and 30 when hedged", () => {
    expect(timeTolerance(false)).toBe(10);
    expect(timeTolerance(true)).toBe(30);
  });

  it("describes gaps in plain words", () => {
    expect(describeGap(5)).toBe("5 min");
    expect(describeGap(90)).toBe("1 h 30 min");
    expect(describeGap(120)).toBe("2 h");
  });
});

describe("hedges", () => {
  it("counts each hedge phrase once", () => {
    expect(countHedges("I think I went out briefly to get some groceries, maybe around 7:30").sort()).toEqual(["around", "i think", "maybe"]);
    expect(countHedges("I don't remember exactly")).toEqual(["i don't remember"]);
    expect(countHedges("No, I was alone.")).toEqual([]);
  });
});

describe("absolutes and polarity", () => {
  it("prefers the longest absolute phrase", () => {
    expect(findAbsolutes("I was at home all evening.")).toEqual(["all evening"]);
    expect(findAbsolutes("No, never.")).toEqual(["never"]);
    expect(findAbsolutes("I knew of him.")).toEqual([]);
  });
  it("detects negation including contractions", () => {
    expect(isNegated("I didn't say that")).toBe(true);
    expect(isNegated("No.")).toBe(true);
    expect(isNegated("I knew of him.")).toBe(false);
  });
});

describe("scope", () => {
  it("separates premises from area", () => {
    expect(detectScope("Have you ever been to the Hargrove Street warehouse? No, never.")).toBe("premises");
    expect(detectScope("I've driven through that part of town.")).toBe("area");
    expect(detectScope("I was at home all evening.")).toBeNull();
  });
});

describe("question similarity", () => {
  it("treats identical questions as 1 and unrelated ones as low", () => {
    expect(questionSimilarity(qa("What time did you go to sleep?"), qa("What time did you go to sleep?"))).toBe(1);
    expect(questionSimilarity(qa("Did you speak to anyone that night?"), qa("Did anyone see you that evening?"))).toBeLessThan(0.3);
    expect(
      questionSimilarity(qa("Had you met Daniel Cho before November 3rd?"), qa("And Daniel Cho — did you know him?")),
    ).toBeGreaterThanOrEqual(0.3);
  });
});

describe("key entities", () => {
  it("splits on commas, semicolons and newlines", () => {
    expect(parseKeyEntities("Daniel Cho, Hargrove Street warehouse;\nTom")).toEqual(["Daniel Cho", "Hargrove Street warehouse", "Tom"]);
  });
  it("matches when most content words are present", () => {
    expect(mentionsEntity("Had you ever visited the Hargrove Street area?", "Hargrove Street warehouse")).toBe(true);
    expect(mentionsEntity("Daniel said hello", "Daniel Cho")).toBe(false);
    expect(mentionsEntity("And Daniel Cho - did you know him?", "Daniel Cho")).toBe(true);
  });
});
