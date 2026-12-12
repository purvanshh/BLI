/**
 * OpenAI adapter: Responses API with a strict JSON-schema text format.
 */
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { toProviderError, type LlmProvider, type ProviderReply, type StructuredRequest } from "../provider";

export type OpenAIEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

/** The subset of a Responses API result we read. */
export interface OpenAIResponseLike {
  model: string;
  status?: string | null;
  incomplete_details?: { reason?: string | null } | null;
  output: Array<{ type: string; content?: Array<{ type: string; text?: string; refusal?: string }> }>;
}

/** Minimal SDK surface, so tests can inject a fake client. */
export interface OpenAIClientLike {
  responses: {
    create: (body: OpenAI.Responses.ResponseCreateParamsNonStreaming, options?: OpenAI.RequestOptions) => PromiseLike<OpenAIResponseLike>;
  };
}

export function readOpenAIResponse(res: OpenAIResponseLike): ProviderReply {
  const parts = res.output.filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
  if (parts.some((p) => p.type === "refusal")) return { kind: "refusal", model: res.model };
  if (res.status === "incomplete") {
    return { kind: "incomplete", reason: res.incomplete_details?.reason ?? "unknown", model: res.model };
  }
  const text = parts.filter((p) => p.type === "output_text").map((p) => p.text ?? "").join("");
  return { kind: "ok", text, model: res.model };
}

export function createOpenAIProvider(opts: {
  apiKey?: string;
  model: string;
  effort: OpenAIEffort | null;
  client?: OpenAIClientLike;
}): LlmProvider {
  const client: OpenAIClientLike = opts.client ?? new OpenAI({ apiKey: opts.apiKey });
  return {
    name: "openai",
    model: opts.model,
    keyVar: "OPENAI_API_KEY",
    modelVar: "OPENAI_MODEL",
    async complete(req: StructuredRequest) {
      const body: OpenAI.Responses.ResponseCreateParamsNonStreaming = {
        model: opts.model,
        instructions: req.system,
        input: req.user,
        max_output_tokens: req.maxOutputTokens,
        text: { format: zodTextFormat(req.schema, req.name) },
        store: false,
      };
      if (opts.effort) body.reasoning = { effort: opts.effort };
      try {
        const res = await client.responses.create(body, { timeout: req.timeoutMs, maxRetries: 1, signal: req.signal });
        return readOpenAIResponse(res);
      } catch (err) {
        throw toProviderError(err) ?? err;
      }
    },
  };
}
