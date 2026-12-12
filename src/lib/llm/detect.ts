/**
 * Step 2: ask the model for candidate pairs, through whichever provider
 * is configured (see provider.ts).
 *
 * - Structured output: the provider is given a JSON schema derived from
 *   the zod contract, so the model cannot return free text or fences.
 * - We still re-validate with zod: the schema is our contract, not the
 *   API's promise.
 * - One retry when the output is unusable (incomplete, unparseable, fails
 *   validation). After that the user gets a plain-language error.
 * - Network/5xx/429 retries are handled once by the SDK itself.
 */
import { DetectionSchema, type Candidate } from "@/lib/domain/candidates";
import type { ErrorCode, ParsedTranscript } from "@/lib/domain/types";
import { ProviderError, type LlmProvider, type ProviderErrorKind } from "./provider";
import { buildUserPrompt, SYSTEM_PROMPT } from "./prompt";

export const MAX_OUTPUT_TOKENS = 32_000;
const MAX_ATTEMPTS = 2;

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

export interface DetectOptions {
  provider: LlmProvider;
  timeoutMs: number;
  signal?: AbortSignal;
  /**
   * Independent passes run in parallel and merged. Each pass misses
   * different pairs, so the union recovers what one fast pass drops; the
   * rules then decide every pair as usual. Default 1.
   */
  samples?: number;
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

function errorFor(kind: ProviderErrorKind, provider: LlmProvider, attempts: number): DetectError {
  const messages: Record<ProviderErrorKind, [ErrorCode, string]> = {
    auth: ["auth", `The ${provider.keyVar} key was rejected. Check it in your .env file, or remove it to run in demo mode.`],
    rate_limited: ["rate_limited", "The model is rate-limited or the account is out of quota. Wait a minute and try again."],
    aborted: ["timeout", "The analysis was cancelled before the model finished."],
    timeout: ["timeout", "The model took too long to respond. Try again; shorter transcripts finish faster."],
    not_found: ["upstream", `The configured model was not found. Check ${provider.modelVar} in your .env file.`],
    bad_request: ["upstream", `The model service rejected the request. Check ${provider.modelVar} and try again.`],
    connection: ["upstream", "Could not reach the model service. Check your internet connection and try again."],
    server: ["upstream", "The model service had a problem. Try again in a moment."],
  };
  const [code, message] = messages[kind];
  return new DetectError(code, message, attempts);
}

/** Run `samples` passes in parallel; merge their candidates. Fails only if every pass fails. */
export async function detectCandidates(input: DetectInput, opts: DetectOptions): Promise<DetectOutput> {
  const n = Math.max(1, Math.min(5, opts.samples ?? 1));
  if (n === 1) return detectOnce(input, opts);
  const settled = await Promise.allSettled(Array.from({ length: n }, () => detectOnce(input, opts)));
  const ok = settled.filter((r): r is PromiseFulfilledResult<DetectOutput> => r.status === "fulfilled").map((r) => r.value);
  if (ok.length === 0) throw (settled[0] as PromiseRejectedResult).reason;
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  const norm = (q: string) => q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const c of ok.flatMap((o) => o.candidates)) {
    const key = `${c.qa_id_1}|${c.qa_id_2}|${c.proposed_type}|${norm(c.quote_1)}|${norm(c.quote_2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(c);
  }
  return { candidates, attempts: Math.max(...ok.map((o) => o.attempts)), model: ok[0].model };
}

async function detectOnce(input: DetectInput, opts: DetectOptions): Promise<DetectOutput> {
  const { provider } = opts;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let reply;
    try {
      reply = await provider.complete({
        name: "contradiction_candidates",
        schema: DetectionSchema,
        system: SYSTEM_PROMPT,
        user: buildUserPrompt(input.a, input.b, input.meta),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeoutMs: opts.timeoutMs,
        signal: opts.signal,
      });
    } catch (err) {
      if (err instanceof ProviderError) throw errorFor(err.kind, provider, attempt);
      console.error("[detect] unexpected error", err);
      throw new DetectError("internal", "Something went wrong while contacting the model. Try again.", attempt);
    }

    if (reply.kind === "refusal") {
      throw new DetectError(
        "model_refused",
        "The model declined to analyse these transcripts. Check that both are deposition testimony and try again.",
        attempt,
      );
    }
    let why: string;
    if (reply.kind === "incomplete") {
      why = `incomplete: ${reply.reason}`;
    } else {
      let json: unknown;
      try {
        json = JSON.parse(reply.text);
        const parsed = DetectionSchema.safeParse(json);
        if (parsed.success) return { candidates: parsed.data.candidates, attempts: attempt, model: reply.model };
        why = `schema validation failed: ${parsed.error.issues[0]?.message ?? "unknown"}`;
      } catch {
        why = reply.text.trim() ? "response was not valid JSON" : "empty response";
      }
    }
    console.warn(`[detect] attempt ${attempt} unusable: ${why}`);
  }
  throw new DetectError("model_invalid", "The model returned an invalid response; we retried once. Try again.", MAX_ATTEMPTS);
}
