/**
 * Anthropic (Claude) adapter: Messages API with a JSON-schema output format.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { toProviderError, type LlmProvider, type ProviderReply, type StructuredRequest } from "../provider";

export type AnthropicEffort = "low" | "medium" | "high" | "xhigh" | "max";

/** The subset of a Messages result we read. */
export interface AnthropicMessageLike {
  model: string;
  stop_reason: string | null;
  content: Array<{ type: string; text?: string }>;
}

/** Minimal SDK surface, so tests can inject a fake client. */
export interface AnthropicClientLike {
  beta: {
    messages: {
      create: (
        body: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming,
        options?: Anthropic.RequestOptions,
      ) => PromiseLike<AnthropicMessageLike>;
    };
  };
}

export function readAnthropicMessage(msg: AnthropicMessageLike): ProviderReply {
  if (msg.stop_reason === "refusal") return { kind: "refusal", model: msg.model };
  if (msg.stop_reason === "max_tokens") return { kind: "incomplete", reason: "max_tokens", model: msg.model };
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  return { kind: "ok", text, model: msg.model };
}

export function createAnthropicProvider(opts: {
  apiKey?: string;
  model: string;
  effort: AnthropicEffort | null;
  client?: AnthropicClientLike;
}): LlmProvider {
  const client: AnthropicClientLike = opts.client ?? (new Anthropic({ apiKey: opts.apiKey }) as unknown as AnthropicClientLike);
  return {
    name: "anthropic",
    model: opts.model,
    keyVar: "ANTHROPIC_API_KEY",
    modelVar: "ANTHROPIC_MODEL",
    async complete(req: StructuredRequest) {
      const body: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming = {
        model: opts.model,
        max_tokens: req.maxOutputTokens,
        system: req.system,
        messages: [{ role: "user", content: req.user }],
        output_config: { format: betaZodOutputFormat(req.schema), ...(opts.effort ? { effort: opts.effort } : {}) },
      };
      try {
        const msg = await client.beta.messages.create(body, { timeout: req.timeoutMs, maxRetries: 1, signal: req.signal });
        return readAnthropicMessage(msg);
      } catch (err) {
        throw toProviderError(err) ?? err;
      }
    },
  };
}
