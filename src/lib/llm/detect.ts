/**
 * Step 2: ask the model (the "judge") for candidate pairs.
 *
 * - OpenAI Responses API with a strict JSON-schema text format derived
 *   from the zod contract, so the model cannot return free text or fences.
 * - We still re-validate with zod: the schema is our contract, not the
 *   API's promise.
 * - One retry when the output is unusable (incomplete, unparseable, fails
 *   validation). After that the user gets a plain-language error.
 * - Network/5xx/429 retries are handled once by the SDK itself.
 */
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { DetectionSchema, type Candidate } from "@/lib/domain/candidates";
import type { ErrorCode, ParsedTranscript } from "@/lib/domain/types";
import { buildUserPrompt, SYSTEM_PROMPT } from "./prompt";

export const MAX_OUTPUT_TOKENS = 32_000;

export type ReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

export class DetectError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly attempts = 0,
  ) {
    super(message);
    this.name = "DetectError";
  }
}

/** The subset of a Responses API result we read. */
export interface JudgeResponse {
  model: string;
  status?: string | null;
  incomplete_details?: { reason?: string | null } | null;
  output: Array<{
    type: string;
    content?: Array<{ type: string; text?: string; refusal?: string }>;
  }>;
}

/** Minimal surface of the SDK we use - lets tests inject a fake client. */
export interface ResponsesClient {
  responses: {
    create: (
      body: OpenAI.Responses.ResponseCreateParamsNonStreaming,
      options?: OpenAI.RequestOptions,
    ) => PromiseLike<JudgeResponse>;
  };
}

export interface DetectOptions {
  client: ResponsesClient;
  model: string;
  effort: ReasoningEffort | null;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface DetectInput {
  a: ParsedTranscript;
  b: ParsedTranscript;
  meta: { a: { witness: string; date: string }; b: { witness: string; date: string } };
}

export interface DetectOutput {
  candidates: Candidate[];
  attempts: number;
  model: string;
}

type Outcome<T> = { ok: true; data: T; model: string } | { ok: false; why: string; refusal?: boolean };

function readResponse<T>(res: JudgeResponse, schema: z.ZodType<T>): Outcome<T> {
  const parts = res.output.filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
  if (parts.some((p) => p.type === "refusal")) return { ok: false, why: "refusal", refusal: true };
  if (res.status === "incomplete") {
    return { ok: false, why: `incomplete: ${res.incomplete_details?.reason ?? "unknown"}` };
  }
  const text = parts
    .filter((p) => p.type === "output_text")
    .map((p) => p.text ?? "")
    .join("");
  if (!text.trim()) return { ok: false, why: "empty response" };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, why: "response was not valid JSON" };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return { ok: false, why: `schema validation failed: ${parsed.error.issues[0]?.message ?? "unknown"}` };
  return { ok: true, data: parsed.data, model: res.model };
}

/** Identify SDK error classes by `instanceof`, falling back to the class name. */
function isKind(err: unknown, cls: abstract new (...args: never[]) => unknown, name: string): boolean {
  if (err instanceof cls) return true;
  const e = err as { name?: unknown; constructor?: { name?: unknown } } | null;
  return e?.name === name || e?.constructor?.name === name;
}

/**
 * Map SDK errors to plain language. HTTP status decides first; class
 * checks fall back to names because the SDK can be loaded twice (ESM +
 * CJS, as under tsx), which breaks `instanceof`.
 */
function mapApiError(err: unknown, attempts: number): DetectError {
  if (err instanceof DetectError) return err;
  const e = (err ?? {}) as { status?: unknown; name?: unknown };
  const status = typeof e.status === "number" ? e.status : undefined;
  const name = typeof e.name === "string" ? e.name : "";

  if (status === 401 || status === 403) {
    return new DetectError(
      "auth",
      "The OpenAI API key was rejected. Check OPENAI_API_KEY in your .env file, or remove it to run in demo mode.",
      attempts,
    );
  }
  if (status === 429) {
    return new DetectError(
      "rate_limited",
      "The model is rate-limited or the account is out of quota. Wait a minute and try again.",
      attempts,
    );
  }
  if (isKind(err, OpenAI.APIUserAbortError, "APIUserAbortError")) {
    return new DetectError("timeout", "The analysis was cancelled before the model finished.", attempts);
  }
  if (isKind(err, OpenAI.APIConnectionTimeoutError, "APIConnectionTimeoutError") || name === "AbortError" || status === 408) {
    return new DetectError("timeout", "The model took too long to respond. Try again; shorter transcripts finish faster.", attempts);
  }
  if (status === 404) {
    return new DetectError("upstream", "The configured model was not found. Check OPENAI_MODEL in your .env file.", attempts);
  }
  if (status === 400 || status === 413 || status === 422) {
    return new DetectError("upstream", "The model service rejected the request. Check OPENAI_MODEL and try again.", attempts);
  }
  if (isKind(err, OpenAI.APIConnectionError, "APIConnectionError")) {
    return new DetectError("upstream", "Could not reach the model service. Check your internet connection and try again.", attempts);
  }
  if (status !== undefined) {
    return new DetectError("upstream", "The model service had a problem. Try again in a moment.", attempts);
  }
  console.error("[detect] unexpected error", err);
  return new DetectError("internal", "Something went wrong while contacting the model. Try again.", attempts);
}

/**
 * One structured call with our retry policy: one retry on unusable
 * output, no retry on refusal, SDK errors mapped to plain language.
 */
async function callStructured<T>(
  schema: z.ZodType<T>,
  formatName: string,
  instructions: string,
  input: string,
  opts: DetectOptions,
): Promise<{ data: T; model: string; attempts: number }> {
  const body: OpenAI.Responses.ResponseCreateParamsNonStreaming = {
    model: opts.model,
    instructions,
    input,
    max_output_tokens: MAX_OUTPUT_TOKENS,
    text: { format: zodTextFormat(schema, formatName) },
    store: false,
  };
  if (opts.effort) body.reasoning = { effort: opts.effort };

  const MAX_ATTEMPTS = 2;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: JudgeResponse;
    try {
      res = await opts.client.responses.create(body, {
        timeout: opts.timeoutMs,
        maxRetries: 1,
        signal: opts.signal,
      });
    } catch (err) {
      throw mapApiError(err, attempt);
    }
    const outcome = readResponse(res, schema);
    if (outcome.ok) return { data: outcome.data, model: outcome.model, attempts: attempt };
    if (outcome.refusal) {
      throw new DetectError(
        "model_refused",
        "The model declined to analyse these transcripts. Check that both are deposition testimony and try again.",
        attempt,
      );
    }
    console.warn(`[detect] ${formatName} attempt ${attempt} unusable: ${outcome.why}`);
  }
  throw new DetectError("model_invalid", "The model returned an invalid response; we retried once. Try again.", MAX_ATTEMPTS);
}

export async function detectCandidates(input: DetectInput, opts: DetectOptions): Promise<DetectOutput> {
  const out = await callStructured(
    DetectionSchema,
    "contradiction_candidates",
    SYSTEM_PROMPT,
    buildUserPrompt(input.a, input.b, input.meta),
    opts,
  );
  return { candidates: out.data.candidates, attempts: out.attempts, model: out.model };
}
