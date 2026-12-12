/**
 * Model configuration from environment variables. Plain module (no
 * server-only guard) so the eval and record scripts can use it; the app
 * reads it through src/lib/config.ts.
 *
 * LLM_PROVIDER picks the model provider (openai or anthropic). Left unset,
 * it is whichever provider has a key, OpenAI first. No key: demo mode.
 */
import type { ProviderName } from "./provider";

/**
 * Defaults per provider. gpt-5.4-mini runs three fast passes in parallel
 * (about 12 s) rather than one slow medium-effort pass (40 to 85 s): on the
 * sample the merged fast passes found the same findings every time.
 */
const DEFAULTS: Record<ProviderName, { model: string; effort: string; efforts: string[]; samples: number }> = {
  openai: { model: "gpt-5.4-mini", effort: "low", efforts: ["none", "minimal", "low", "medium", "high", "xhigh"], samples: 3 },
  anthropic: { model: "claude-opus-5-5", effort: "medium", efforts: ["low", "medium", "high", "xhigh", "max"], samples: 1 },
};

export interface ServerConfig {
  provider: ProviderName;
  apiKey: string | null;
  model: string;
  effort: string | null;
  /** Parallel detection passes, merged (LLM_SAMPLES, 1 to 5). */
  samples: number;
  timeoutMs: number;
  mode: "live" | "demo";
}

export function readEffort(provider: ProviderName, raw: string | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  if (!v) return DEFAULTS[provider].effort;
  if (v === "default" || v === "off") return null; // Let the model use its own default.
  return DEFAULTS[provider].efforts.includes(v) ? v : DEFAULTS[provider].effort;
}

export function getConfig(): ServerConfig {
  const env = (k: string) => process.env[k]?.trim() || undefined;
  const keys = { openai: env("OPENAI_API_KEY"), anthropic: env("ANTHROPIC_API_KEY") };
  const requested = env("LLM_PROVIDER")?.toLowerCase();
  const provider: ProviderName =
    requested === "anthropic" || requested === "openai"
      ? requested
      : keys.openai
        ? "openai"
        : keys.anthropic
          ? "anthropic"
          : "openai";
  const apiKey = keys[provider] ?? null;
  const prefix = provider === "openai" ? "OPENAI" : "ANTHROPIC";
  const timeoutSec = Number(env("LLM_TIMEOUT_SECONDS") ?? env(`${prefix}_TIMEOUT_SECONDS`));
  return {
    provider,
    apiKey,
    model: env(`${prefix}_MODEL`) ?? DEFAULTS[provider].model,
    effort: readEffort(provider, env(`${prefix}_REASONING_EFFORT`) ?? env(`${prefix}_EFFORT`)),
    samples: (() => {
      const n = Number(env("LLM_SAMPLES"));
      return Number.isInteger(n) && n >= 1 && n <= 5 ? n : DEFAULTS[provider].samples;
    })(),
    timeoutMs: Number.isFinite(timeoutSec) && timeoutSec > 0 ? timeoutSec * 1000 : 120_000,
    mode: apiKey ? "live" : "demo",
  };
}
