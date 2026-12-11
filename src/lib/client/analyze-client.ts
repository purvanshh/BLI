/**
 * Browser side of POST /api/analyze: sends the request and reads the
 * NDJSON event stream. Every failure becomes a plain-language message.
 */
import type { AnalysisResult, AnalyzeEvent, AnalyzeRequest, PipelineStep } from "@/lib/domain/types";

export class ClientAnalysisError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = "ClientAnalysisError";
  }
}

export interface ProgressHandler {
  (step: PipelineStep, status: "active" | "done", detail?: string): void;
}

export async function requestAnalysis(
  body: AnalyzeRequest,
  onProgress: ProgressHandler,
  signal?: AbortSignal,
): Promise<AnalysisResult> {
  let res: Response;
  try {
    res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ClientAnalysisError("Could not reach the server. Check that the app is still running and try again.", "network");
  }

  if (!res.ok || !res.body) {
    let message = "The server could not process the request. Try again.";
    let code = "http";
    try {
      const data = (await res.json()) as { message?: string; code?: string };
      if (data.message) message = data.message;
      if (data.code) code = data.code;
    } catch {
      // Non-JSON error page - keep the generic message.
    }
    throw new ClientAnalysisError(message, code);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: AnalysisResult | null = null;

  const handle = (line: string) => {
    if (!line.trim()) return;
    let event: AnalyzeEvent;
    try {
      event = JSON.parse(line) as AnalyzeEvent;
    } catch {
      throw new ClientAnalysisError("The server sent an unreadable response. Try again.", "protocol");
    }
    if (event.type === "progress") onProgress(event.step, event.status, event.detail);
    else if (event.type === "error") throw new ClientAnalysisError(event.message, event.code);
    else if (event.type === "result") result = event.result;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl = buffer.indexOf("\n");
    while (nl !== -1) {
      handle(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      nl = buffer.indexOf("\n");
    }
  }
  handle(buffer);

  if (!result) {
    throw new ClientAnalysisError("The analysis stopped before it finished. Try again.", "incomplete");
  }
  return result;
}
