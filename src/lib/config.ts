/**
 * Server-only configuration, read at request time (never at build time) so
 * the same Docker image works with or without a key.
 */
import "server-only";

export { getConfig, readEffort, type ServerConfig } from "@/lib/llm/env";
