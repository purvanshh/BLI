/**
 * The one interface every model provider implements. Step 2 needs exactly
 * one thing from a model: a JSON document that matches a schema. Swapping
 * providers is a config change (LLM_PROVIDER), never a code change.
 */
import type { z } from "zod";

export type ProviderName = "openai" | "anthropic";

export interface StructuredRequest {
  /** Identifier for the JSON schema, e.g. "contradiction_candidates". */
  name: string;
  schema: z.ZodType;
  system: string;
  user: string;
  maxOutputTokens: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

export type ProviderReply =
  | { kind: "ok"; text: string; model: string }
  | { kind: "refusal"; model: string }
  | { kind: "incomplete"; reason: string; model: string };

export type ProviderErrorKind =
  | "auth"
  | "rate_limited"
  | "timeout"
  | "aborted"
  | "not_found"
  | "bad_request"
  | "connection"
  | "server";

/** SDK errors translated by the adapter that understands them. */
export class ProviderError extends Error {
  constructor(
    public readonly kind: ProviderErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface LlmProvider {
  name: ProviderName;
  model: string;
  /** Environment variable holding this provider's key, for error messages. */
  keyVar: string;
  modelVar: string;
  complete(req: StructuredRequest): Promise<ProviderReply>;
}

/** Translate an SDK error by HTTP status and error class name (both SDKs share them). */
export function toProviderError(err: unknown): ProviderError | null {
  const e = (err ?? {}) as { status?: unknown; name?: unknown; message?: unknown; constructor?: { name?: unknown } };
  const status = typeof e.status === "number" ? e.status : undefined;
  const names = [e.name, e.constructor?.name].filter((x): x is string => typeof x === "string");
  const msg = typeof e.message === "string" ? e.message : "provider error";
  const is = (n: string) => names.includes(n);
  if (status === 401 || status === 403) return new ProviderError("auth", msg);
  if (status === 429) return new ProviderError("rate_limited", msg);
  if (is("APIUserAbortError") || is("AbortError")) return new ProviderError("aborted", msg);
  if (is("APIConnectionTimeoutError") || status === 408) return new ProviderError("timeout", msg);
  if (status === 404) return new ProviderError("not_found", msg);
  if (status === 400 || status === 413 || status === 422) return new ProviderError("bad_request", msg);
  if (is("APIConnectionError")) return new ProviderError("connection", msg);
  if (status !== undefined) return new ProviderError("server", msg);
  return null;
}
