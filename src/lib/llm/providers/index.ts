import type { ServerConfig } from "../env";
import type { LlmProvider } from "../provider";
import { createAnthropicProvider, type AnthropicEffort } from "./anthropic";
import { createOpenAIProvider, type OpenAIEffort } from "./openai";

/** Build the configured provider. Only called in live mode. */
export function createProvider(config: ServerConfig): LlmProvider {
  if (config.provider === "anthropic") {
    return createAnthropicProvider({
      apiKey: config.apiKey ?? undefined,
      model: config.model,
      effort: config.effort as AnthropicEffort | null,
    });
  }
  return createOpenAIProvider({ apiKey: config.apiKey ?? undefined, model: config.model, effort: config.effort as OpenAIEffort | null });
}
