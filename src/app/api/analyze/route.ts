/**
 * POST /api/analyze
 *
 * Validates the request, then streams newline-delimited JSON events:
 * progress for each pipeline step, then exactly one `result` or `error`.
 * The API key never leaves the server.
 */
import OpenAI from "openai";
import { AnalysisError, runAnalysis, type Detector } from "@/lib/analyze";
import { getConfig } from "@/lib/config";
import { AnalyzeRequestSchema, type AnalyzeEvent } from "@/lib/domain/types";
import { BodyTooLargeError, clientKey, createRateLimiter, readBodyCapped } from "@/lib/server/guards";

export const maxDuration = 300;

const MAX_BODY_BYTES = 200_000;

/** Live calls spend the operator's quota: bound them per client and globally. */
const limiter = createRateLimiter({ perClient: 6, windowMs: 60_000, maxConcurrent: 4 });

function jsonError(status: number, code: string, message: string) {
  return Response.json({ type: "error", code, message }, { status });
}

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = JSON.parse(await readBodyCapped(request, MAX_BODY_BYTES));
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return jsonError(413, "invalid_input", "The transcripts are too large. Keep each under 60,000 characters.");
    }
    return jsonError(400, "invalid_input", "The request could not be read. Reload the page and try again.");
  }

  const parsed = AnalyzeRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return jsonError(400, "invalid_input", issue?.message ?? "The request was not valid.");
  }

  const config = getConfig();

  let release = () => {};
  if (config.mode === "live") {
    const admission = limiter.admit(clientKey(request));
    if (!admission.ok) {
      const message =
        admission.reason === "busy"
          ? "The server is analysing other transcripts right now. Try again in a few seconds."
          : `Too many analyses in a short time. Try again in ${admission.retryAfterSec} seconds.`;
      return Response.json(
        { type: "error", code: "rate_limited", message },
        { status: 429, headers: { "Retry-After": String(admission.retryAfterSec) } },
      );
    }
    release = admission.release;
  }

  // Cancel the model call only when the browser disconnects. (Do not use
  // request.signal: it fires once the handler has returned the stream.)
  const upstream = new AbortController();
  const detector: Detector =
    config.mode === "live"
      ? {
          mode: "live",
          options: {
            client: new OpenAI({ apiKey: config.apiKey ?? undefined }),
            model: config.model,
            effort: config.effort,
            timeoutMs: config.timeoutMs,
            signal: upstream.signal,
          },
        }
      : { mode: "demo" };

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AnalyzeEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // Client went away; nothing to do.
        }
      };
      try {
        const result = await runAnalysis(parsed.data, detector, send);
        send({ type: "result", result });
      } catch (err) {
        if (err instanceof AnalysisError) {
          send({ type: "error", code: err.code, message: err.message });
        } else {
          console.error("[analyze] unexpected failure", err);
          send({ type: "error", code: "internal", message: "Something went wrong on our side. Try again." });
        }
      } finally {
        release();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
    cancel() {
      upstream.abort();
      release();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
