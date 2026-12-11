/**
 * Server-only configuration. Read at request time (never at build time)
 * so the same Docker image works with or without a key.
 */
import "server-only";
import type { ReasoningEffort } from "@/lib/llm/detect";

export const DEFAULT_MODEL = "gpt-5.4-mini";
export const DEFAULT_EFFORT: ReasoningEffort = "medium";

const EFFORTS: ReasoningEffort[] = ["none", "minimal", "low", "medium", "high", "xhigh"];

export interface ServerConfig {
  apiKey: string | null;
  model: string;
  effort: ReasoningEffort | null;
  timeoutMs: number;
  mode: "live" | "demo";
}

export function readEffort(raw: string | undefined): ReasoningEffort | null {
  const v = raw?.trim().toLowerCase();
  if (!v) return DEFAULT_EFFORT;
  if (v === "default" || v === "off") return null; // Let the model use its own default.
  return EFFORTS.includes(v as ReasoningEffort) ? (v as ReasoningEffort) : DEFAULT_EFFORT;
}

export function getConfig(): ServerConfig {
  const apiKey = process.env.OPENAI_API_KEY?.trim() || null;
  const timeoutSec = Number(process.env.OPENAI_TIMEOUT_SECONDS);
  return {
    apiKey,
    model: process.env.OPENAI_MODEL?.trim() || DEFAULT_MODEL,
    effort: readEffort(process.env.OPENAI_REASONING_EFFORT),
    timeoutMs: Number.isFinite(timeoutSec) && timeoutSec > 0 ? timeoutSec * 1000 : 120_000,
    mode: apiKey ? "live" : "demo",
  };
}
