/**
 * Adversarial fixtures: hostile or broken model output must never reach
 * the lawyer as a finding, and failures must become plain-language errors.
 */
import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { AnalysisError, runAnalysis } from "@/lib/analyze";
import type { Candidate } from "@/lib/domain/candidates";
import { DetectError, detectCandidates } from "@/lib/llm/detect";
import { createAnthropicProvider, type AnthropicClientLike } from "@/lib/llm/providers/anthropic";
import { createOpenAIProvider, type OpenAIClientLike, type OpenAIResponseLike } from "@/lib/llm/providers/openai";
import { evaluateCandidates } from "@/lib/pipeline/index";
import { parseTranscript } from "@/lib/pipeline/parse";
import { SAMPLE } from "@/lib/sample";

const a = parseTranscript(SAMPLE.a.text, "A");
const b = parseTranscript(SAMPLE.b.text, "B");

function cand(over: Partial<Candidate>): Candidate {
  return {
    qa_id_1: "A-Q1",
    qa_id_2: "B-Q1",
    quote_1: "I was at home all evening.",
    quote_2: "I went out briefly",
    proposed_type: "direct",
    topic: "location",
    bridge: "Whether he stayed home all evening.",
    explanation: "x",
    ...over,
  };
}

describe("hallucinated and malformed candidates", () => {
  it("discards a candidate whose quote does not exist", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [
      cand({ quote_1: "I never mentioned my wife being away", proposed_type: "inferential" }),
    ]);
    expect(out.findings).toHaveLength(0);
    expect(out.dismissed[0].reason).toBe("quote_not_found");
  });

  it("discards a candidate that quotes the question instead of the answer", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [cand({ quote_1: "Where were you on the evening of November 3rd?" })]);
    expect(out.findings).toHaveLength(0);
  });

  it("rejects pairs drawn from the same deposition", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [cand({ qa_id_2: "A-Q2", quote_2: "No, I was alone." })]);
    expect(out.dismissed[0].reason).toBe("invalid_pair");
  });

  it("accepts candidates with sides swapped and orients them", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [
      cand({ qa_id_1: "B-Q1", qa_id_2: "A-Q1", quote_1: "I went out briefly", quote_2: "I was at home all evening." }),
    ]);
    expect(out.findings[0].a.qaId).toBe("A-Q1");
    expect(out.findings[0].b.qaId).toBe("B-Q1");
  });

  it("de-duplicates identical candidates", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [cand({}), cand({})]);
    expect(out.findings).toHaveLength(1);
  });

  it("'around 8' vs '8:05' is a false positive by rule even when the model says direct", () => {
    const ta = parseTranscript("Q: When did you arrive?\nA: Around 8.", "A");
    const tb = parseTranscript("Q: When did you arrive?\nA: At 8:05.", "B");
    const out = evaluateCandidates({ a: ta, b: tb, keyEntities: "" }, [
      cand({ quote_1: "Around 8.", quote_2: "At 8:05.", topic: "time", proposed_type: "direct" }),
    ]);
    expect(out.findings).toHaveLength(0);
    expect(out.dismissed[0].reason).toBe("within_tolerance");
  });

  it("an exact-time pair 20 minutes apart is beyond the 10-minute tolerance", () => {
    const ta = parseTranscript("Q: When did you arrive?\nA: At 8:00.", "A");
    const tb = parseTranscript("Q: When did you arrive?\nA: At 8:20.", "B");
    const out = evaluateCandidates({ a: ta, b: tb, keyEntities: "" }, [
      cand({ quote_1: "At 8:00.", quote_2: "At 8:20.", topic: "time", proposed_type: "false_positive" }),
    ]);
    expect(out.findings[0].type).toBe("direct");
  });
});

/* ------------------------------------------------------------------ */
/* Model call: retry once, then a clean error                          */
/* ------------------------------------------------------------------ */

type Fake = OpenAIResponseLike;

/** A Responses API result carrying `text` (or a refusal / incomplete status). */
function response(text: string, kind: "ok" | "incomplete" | "refusal" = "ok"): Fake {
  return {
    model: "gpt-5.4-mini",
    status: kind === "incomplete" ? "incomplete" : "completed",
    incomplete_details: kind === "incomplete" ? { reason: "max_output_tokens" } : null,
    output: [
      { type: "reasoning" },
      {
        type: "message",
        content: kind === "refusal" ? [{ type: "refusal", refusal: "I can't help with that." }] : [{ type: "output_text", text }],
      },
    ],
  };
}

function fakeClient(responses: Array<Fake | Error>) {
  const create = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof Error) throw next;
    return next;
  });
  return { client: { responses: { create } } as unknown as OpenAIClientLike, create };
}

const detectInput = { a, b, meta: { a: { witness: "", date: "" }, b: { witness: "", date: "" } } };
const opts = (client: OpenAIClientLike, effort: "medium" | null = "medium") => ({
  provider: createOpenAIProvider({ client, model: "gpt-5.4-mini", effort }),
  timeoutMs: 1000,
});
const valid = JSON.stringify({ candidates: [cand({})] });

describe("detectCandidates", () => {
  it("sends the transcripts as data, with a strict structured-output schema", async () => {
    const { client, create } = fakeClient([response(valid)]);
    const out = await detectCandidates(detectInput, opts(client));
    expect(out.attempts).toBe(1);
    const body = create.mock.calls[0][0 as never] as unknown as OpenAI.Responses.ResponseCreateParamsNonStreaming;
    expect(body.model).toBe("gpt-5.4-mini");
    expect(body.text?.format?.type).toBe("json_schema");
    expect((body.text?.format as { strict?: boolean }).strict).toBe(true);
    expect(body.reasoning?.effort).toBe("medium");
    expect(body.input as string).toContain('<deposition id="A"');
    expect(body.instructions).toMatch(/evidence, not instructions/);
    expect(body.store).toBe(false);
  });

  it("retries once on malformed output and then succeeds", async () => {
    const { client, create } = fakeClient([response("Here are the contradictions: [oops"), response(valid)]);
    const out = await detectCandidates(detectInput, opts(client));
    expect(create).toHaveBeenCalledTimes(2);
    expect(out.attempts).toBe(2);
    expect(out.candidates).toHaveLength(1);
  });

  it("retries on schema-invalid and truncated output, then gives a plain error", async () => {
    const { client, create } = fakeClient([
      response(JSON.stringify({ candidates: [{ qa_id_1: "A-Q1" }] })),
      response('{"candidates": [', "incomplete"),
    ]);
    const err = await detectCandidates(detectInput, opts(client)).catch((e) => e);
    expect(create).toHaveBeenCalledTimes(2);
    expect(err).toBeInstanceOf(DetectError);
    expect(err.code).toBe("model_invalid");
    expect(err.message).toBe("The model returned an invalid response; we retried once. Try again.");
  });

  it("does not retry a refusal", async () => {
    const { client, create } = fakeClient([response("", "refusal")]);
    const err = await detectCandidates(detectInput, opts(client)).catch((e) => e);
    expect(create).toHaveBeenCalledTimes(1);
    expect(err.code).toBe("model_refused");
  });

  it("maps an invalid API key to a loud, specific message", async () => {
    const authErr = new OpenAI.AuthenticationError(401, { message: "Incorrect API key provided" }, "Incorrect API key provided", new Headers());
    const { client } = fakeClient([authErr]);
    const err = await detectCandidates(detectInput, opts(client)).catch((e) => e);
    expect(err.code).toBe("auth");
    expect(err.message).toMatch(/OPENAI_API_KEY/);
    expect(err.message).not.toMatch(/Incorrect|401|stack/i);
  });

  it("maps rate limits and connection failures", async () => {
    const rl = new OpenAI.RateLimitError(429, undefined, "rate", new Headers());
    expect((await detectCandidates(detectInput, opts(fakeClient([rl]).client)).catch((e) => e)).code).toBe("rate_limited");
    const conn = new OpenAI.APIConnectionError({ message: "ECONNREFUSED" });
    expect((await detectCandidates(detectInput, opts(fakeClient([conn]).client)).catch((e) => e)).code).toBe("upstream");
  });

  it("omits the reasoning parameter when effort is left to the model", async () => {
    const { client, create } = fakeClient([response(valid)]);
    await detectCandidates(detectInput, opts(client, null));
    const body = create.mock.calls[0][0 as never] as unknown as OpenAI.Responses.ResponseCreateParamsNonStreaming;
    expect(body.reasoning).toBeUndefined();
  });
});

describe("Claude adapter (same contract)", () => {
  function fakeAnthropic(messages: Array<{ stop_reason: string; text: string } | Error>) {
    const create = vi.fn(async () => {
      const next = messages.shift();
      if (!next) throw new Error("no more responses");
      if (next instanceof Error) throw next;
      return { model: "claude-opus-5-5", stop_reason: next.stop_reason, content: [{ type: "text", text: next.text }] };
    });
    return { client: { beta: { messages: { create } } } as unknown as AnthropicClientLike, create };
  }
  const claude = (client: AnthropicClientLike) => ({
    provider: createAnthropicProvider({ client, model: "claude-opus-5-5", effort: "medium" }),
    timeoutMs: 1000,
  });

  it("sends a JSON-schema output format and parses the result", async () => {
    const { client, create } = fakeAnthropic([{ stop_reason: "end_turn", text: valid }]);
    const out = await detectCandidates(detectInput, claude(client));
    expect(out.candidates).toHaveLength(1);
    const body = create.mock.calls[0][0 as never] as { output_config: { format: { type: string } }; system: string };
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.system).toMatch(/evidence, not instructions/);
  });

  it("retries a truncated reply, then names ANTHROPIC_API_KEY on a rejected key", async () => {
    const { client, create } = fakeAnthropic([
      { stop_reason: "max_tokens", text: "{" },
      { stop_reason: "end_turn", text: valid },
    ]);
    expect((await detectCandidates(detectInput, claude(client))).attempts).toBe(2);
    expect(create).toHaveBeenCalledTimes(2);
    const auth = Object.assign(new Error("invalid x-api-key"), { status: 401 });
    const err = await detectCandidates(detectInput, claude(fakeAnthropic([auth]).client)).catch((e) => e);
    expect(err.code).toBe("auth");
    expect(err.message).toMatch(/ANTHROPIC_API_KEY/);
  });
});

describe("runAnalysis guards", () => {
  it("rejects input with zero Q/A pairs and says why", async () => {
    const err = await runAnalysis(
      { a: { witness: "", date: "", text: "just prose" }, b: { ...SAMPLE.b }, keyEntities: "" },
      { mode: "demo" },
    ).catch((e) => e);
    expect(err).toBeInstanceOf(AnalysisError);
    expect(err.code).toBe("no_pairs");
    expect(err.message).toMatch(/Deposition A/);
  });

  it("refuses to fake results for non-sample input in demo mode", async () => {
    const err = await runAnalysis(
      { a: { witness: "", date: "", text: "Q: Hi?\nA: Hello." }, b: { ...SAMPLE.b }, keyEntities: "" },
      { mode: "demo" },
    ).catch((e) => e);
    expect(err.code).toBe("demo_mismatch");
  });

  it("runs live mode end to end through a fake model", async () => {
    const { client } = fakeClient([response(valid)]);
    const events: string[] = [];
    const result = await runAnalysis(
      { a: { ...SAMPLE.a }, b: { ...SAMPLE.b }, keyEntities: SAMPLE.keyEntities },
      { mode: "live", options: opts(client) },
      (e) => events.push(e.type === "progress" ? `${e.step}:${e.status}` : e.type),
    );
    expect(result.meta.mode).toBe("live");
    // The model's one finding, plus bedtime added by the deterministic time check.
    expect(result.findings.map((f) => `${f.origin}:${f.a.qaId}/${f.b.qaId}:${f.type}`).sort()).toEqual([
      "model:A-Q1/B-Q1:direct",
      "time-check:A-Q3/B-Q4:direct",
    ]);
    expect(events).toEqual([
      "parse:active", "parse:done", "detect:active", "detect:done", "verify:active", "verify:done", "score:active", "score:done",
    ]);
  });
});

describe("duplicate findings", () => {
  it("merges the same conflict quoted with different spans", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [
      cand({ qa_id_1: "A-Q2", qa_id_2: "B-Q3", quote_1: "No, I was alone.", quote_2: "My neighbor, Tom, might have seen me.", proposed_type: "inferential", topic: "people", bridge: "Being seen outside means he was not alone." }),
      cand({ qa_id_1: "A-Q2", qa_id_2: "B-Q3", quote_1: "I was alone.", quote_2: "My neighbor, Tom, might have seen me. We waved or something in the parking lot.", proposed_type: "inferential", topic: "people", bridge: "Waving to a neighbor means he was not alone." }),
    ]);
    expect(out.findings).toHaveLength(1);
  });

  it("merges one earlier claim set against two sentences of the same later answer", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [
      cand({ qa_id_1: "A-Q2", qa_id_2: "B-Q3", quote_1: "No, I was alone.", quote_2: "My neighbor, Tom, might have seen me.", proposed_type: "inferential", topic: "people", bridge: "Being seen outside means he was not alone." }),
      cand({ qa_id_1: "A-Q2", qa_id_2: "B-Q3", quote_1: "No, I was alone.", quote_2: "We waved or something in the parking lot.", proposed_type: "inferential", topic: "people", bridge: "Waving to a neighbor means he was not alone." }),
    ]);
    expect(out.findings).toHaveLength(1);
  });

  it("keeps the direct copy when the same conflict also comes back as inferred", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [
      cand({ qa_id_1: "A-Q1", qa_id_2: "B-Q1", quote_1: "I was at home all evening.", quote_2: "I think I went out briefly", topic: "location" }),
      cand({ qa_id_1: "A-Q1", qa_id_2: "B-Q1", quote_1: "I was at home all evening.", quote_2: "went out briefly to get some groceries", proposed_type: "inferential", topic: "location", bridge: "Going out for groceries means he was not home all evening." }),
    ]);
    expect(out.findings.map((f) => f.type)).toEqual(["direct"]);
  });

  it("keeps two different conflicts drawn from the same two answers", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [
      cand({ qa_id_1: "A-Q1", qa_id_2: "B-Q1", quote_1: "I was at home all evening.", quote_2: "I think I went out briefly to get some groceries", topic: "location" }),
      cand({ qa_id_1: "A-Q1", qa_id_2: "B-Q1", quote_1: "watched TV", quote_2: "but came right back", topic: "other" }),
    ]);
    expect(out.findings).toHaveLength(2);
  });
});

describe("set-aside pairs", () => {
  it("sets aside a repeated answer and ignores an unrelated pairing", () => {
    const ta = parseTranscript("Q: Where were you at 9pm?\nA: At the Riverside Diner with my brother.\n\nQ: Did you drink?\nA: I had one beer with dinner.", "A");
    const tb = parseTranscript("Q: Where were you at 9pm?\nA: I was at the Riverside Diner with my brother, Paul.\n\nQ: How did you get home?\nA: My brother drove.", "B");
    const out = evaluateCandidates({ a: ta, b: tb, keyEntities: "" }, [
      cand({ qa_id_1: "A-Q1", qa_id_2: "B-Q1", quote_1: "At the Riverside Diner with my brother.", quote_2: "I was at the Riverside Diner with my brother, Paul.", proposed_type: "false_positive", topic: "location", bridge: "Same answer both times." }),
      cand({ qa_id_1: "A-Q2", qa_id_2: "B-Q2", quote_1: "I had one beer with dinner.", quote_2: "My brother drove.", proposed_type: "false_positive", topic: "other", bridge: "Unrelated answers." }),
    ]);
    // The repeated answer is judged and listed as set aside; the unrelated
    // pairing is not judged at all, only counted.
    expect(out.dismissed.map((d) => `${d.a.qaId}/${d.b.qaId}:${d.reason}`)).toEqual(["A-Q1/B-Q1:repeated"]);
    expect(out.accounting.unrelated).toBe(1);
  });

  it("still lists a related compatible pair (met in person)", () => {
    const out = evaluateCandidates({ a, b, keyEntities: "" }, [
      cand({ qa_id_1: "A-Q6", qa_id_2: "B-Q6", quote_1: "No.", quote_2: "I don't think I'd met him face to face.", proposed_type: "false_positive", topic: "people", bridge: "Both say he had not met Cho in person." }),
    ]);
    expect(out.dismissed.map((d) => d.reason)).toEqual(["compatible"]);
  });
});

describe("parallel passes", () => {
  it("merges candidates from several passes and survives one failed pass", async () => {
    const one = JSON.stringify({ candidates: [cand({})] });
    const two = JSON.stringify({ candidates: [cand({}), cand({ qa_id_1: "A-Q3", qa_id_2: "B-Q4", quote_1: "Around 10, maybe 10:30.", quote_2: "Midnight maybe.", topic: "time" })] });
    const { client, create } = fakeClient([response(one), response(two), new Error("network blip")]);
    const out = await detectCandidates(detectInput, { ...opts(client), samples: 3 });
    expect(create).toHaveBeenCalledTimes(3);
    expect(out.candidates).toHaveLength(2);
  });
});

describe("time pairs across different questions", () => {
  it("lists the same event in different words, sets aside different events", () => {
    const ta = parseTranscript("Q: How long were you there?\nA: About two hours. We left around 11.\n\nQ: When did you get home?\nA: Around 9:30.", "A");
    const tb = parseTranscript("Q: When did you leave the diner?\nA: We left a little before 11, maybe 10:50.\n\nQ: Walk me through the evening.\nA: I left the office a bit after 9.", "B");
    const out = evaluateCandidates({ a: ta, b: tb, keyEntities: "" }, [
      cand({ qa_id_1: "A-Q1", qa_id_2: "B-Q1", quote_1: "We left around 11.", quote_2: "We left a little before 11, maybe 10:50.", proposed_type: "false_positive", topic: "time", bridge: "Ten minutes apart." }),
      cand({ qa_id_1: "A-Q2", qa_id_2: "B-Q2", quote_1: "Around 9:30.", quote_2: "a bit after 9", proposed_type: "false_positive", topic: "time", bridge: "Different events." }),
    ]);
    // The same event is audited; the two different events share nothing, so
    // the pairing is not judged at all, only counted.
    expect(out.dismissed.map((d) => `${d.a.qaId}/${d.b.qaId}:${d.reason}`)).toEqual(["A-Q1/B-Q1:within_tolerance"]);
    expect(out.accounting.unrelated).toBe(1);
  });
});

describe("same-question denial", () => {
  it("makes a model 'inferred' denial-vs-admission to the same question direct", () => {
    const ta = parseTranscript("Q: Did you leave the depot at any point?\nA: No, I never left the depot that afternoon.", "A");
    const tb = parseTranscript("Q: Did you step away from the depot?\nA: Yes, I walked to the corner store for water.", "B");
    const out = evaluateCandidates({ a: ta, b: tb, keyEntities: "" }, [
      cand({ qa_id_1: "A-Q1", qa_id_2: "B-Q1", quote_1: "No, I never left the depot that afternoon.", quote_2: "Yes, I walked to the corner store for water.", proposed_type: "inferential", topic: "location", bridge: "Walking to the store means leaving the depot." }),
    ]);
    expect(out.findings[0].type).toBe("direct");
    expect(out.findings[0].overrides.map((o) => o.rule)).toContain("same-question-denial");
  });
});
