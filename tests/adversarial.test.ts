/**
 * Adversarial fixtures: hostile or broken model output must never reach
 * the lawyer as a finding, and failures must become plain-language errors.
 */
import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { AnalysisError, runAnalysis } from "@/lib/analyze";
import type { Candidate } from "@/lib/domain/candidates";
import { DetectError, detectCandidates, type JudgeResponse, type ResponsesClient } from "@/lib/llm/detect";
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

type Fake = JudgeResponse;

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
  return { client: { responses: { create } } as unknown as ResponsesClient, create };
}

const detectInput = { a, b, meta: { a: { witness: "", date: "" }, b: { witness: "", date: "" } } };
const opts = (client: ResponsesClient) => ({ client, model: "gpt-5.4-mini", effort: "medium" as const, timeoutMs: 1000 });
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
    await detectCandidates(detectInput, { ...opts(client), effort: null });
    const body = create.mock.calls[0][0 as never] as unknown as OpenAI.Responses.ResponseCreateParamsNonStreaming;
    expect(body.reasoning).toBeUndefined();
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
    expect(result.findings).toHaveLength(1);
    expect(events).toEqual([
      "parse:active", "parse:done", "detect:active", "detect:done", "verify:active", "verify:done", "score:active", "score:done",
    ]);
  });
});
