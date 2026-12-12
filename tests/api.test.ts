/**
 * Route handler contract: validation, streaming protocol, and that the
 * API key never appears in any response.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyzeEvent } from "@/lib/domain/types";
import { SAMPLE } from "@/lib/sample";

vi.mock("next/server", () => ({ connection: async () => {} }));

async function readEvents(res: Response): Promise<AnalyzeEvent[]> {
  const text = await res.text();
  return text
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as AnalyzeEvent);
}

function post(body: unknown) {
  return new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/analyze (demo mode)", () => {
  beforeEach(() => vi.stubEnv("OPENAI_API_KEY", ""));
  afterEach(() => vi.unstubAllEnvs());

  it("streams progress then a result for the sample", async () => {
    const { POST } = await import("@/app/api/analyze/route");
    const res = await POST(post({ a: SAMPLE.a, b: SAMPLE.b, keyEntities: SAMPLE.keyEntities }));
    expect(res.headers.get("content-type")).toMatch(/ndjson/);
    const events = await readEvents(res);
    expect(events.filter((e) => e.type === "progress")).toHaveLength(8);
    const last = events.at(-1)!;
    expect(last.type).toBe("result");
    if (last.type === "result") {
      expect(last.result.meta.mode).toBe("demo");
      expect(last.result.findings).toHaveLength(5);
    }
  });

  it("rejects malformed JSON with a plain message", async () => {
    const { POST } = await import("@/app/api/analyze/route");
    const res = await POST(post("{not json"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.message).not.toMatch(/Unexpected token|SyntaxError/);
  });

  it("rejects transcripts over the size limit with a clear message", async () => {
    const { POST } = await import("@/app/api/analyze/route");
    const res = await POST(post({ a: { text: "Q: a\nA: b\n".repeat(7000) }, b: SAMPLE.b, keyEntities: "" }));
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/longer than 60,000 characters/);
  });

  it("rejects a schema-invalid body", async () => {
    const { POST } = await import("@/app/api/analyze/route");
    const res = await POST(post({ a: { text: 42 }, b: SAMPLE.b }));
    expect(res.status).toBe(400);
  });
});

describe("GET /api/status", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reports demo mode without a key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const { GET } = await import("@/app/api/status/route");
    expect(await (await GET()).json()).toEqual({ mode: "demo", provider: null, model: null });
  });

  it("reports live mode and the model, never the key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-proj-secret-value");
    vi.stubEnv("OPENAI_MODEL", "gpt-5.4-mini");
    const { GET } = await import("@/app/api/status/route");
    const text = await (await GET()).text();
    expect(JSON.parse(text)).toEqual({ mode: "live", provider: "openai", model: "gpt-5.4-mini" });
    expect(text).not.toContain("sk-proj");
  });
});

describe("POST /api/analyze (live mode)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("openai");
    vi.resetModules();
  });

  it("does not abort the model call when the handler returns the stream (regression)", async () => {
    vi.resetModules();
    vi.stubEnv("OPENAI_API_KEY", "sk-proj-test");
    const seen: { aborted: boolean | undefined } = { aborted: undefined };
    vi.doMock("openai", async (importOriginal) => {
      const actual = await importOriginal<typeof import("openai")>();
      class FakeOpenAI {
        responses = {
            create: async (_body: unknown, opts: { signal?: AbortSignal }) => {
              // Simulate model latency; the response has been returned by now.
              await new Promise((r) => setTimeout(r, 20));
              seen.aborted = opts.signal?.aborted;
              if (opts.signal?.aborted) throw new Error("aborted");
              return {
                model: "gpt-5.4-mini",
                status: "completed",
                output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ candidates: [] }) }] }],
              };
            },
        };
      }
      return { ...actual, default: FakeOpenAI };
    });
    const { POST } = await import("@/app/api/analyze/route");
    // Next.js aborts request.signal once the handler has returned; mimic that.
    const requestAbort = new AbortController();
    const req = new Request("http://localhost/api/analyze", {
      method: "POST",
      body: JSON.stringify({ a: SAMPLE.a, b: SAMPLE.b, keyEntities: "" }),
      signal: requestAbort.signal,
    });
    const res = await POST(req);
    requestAbort.abort();
    const events = await readEvents(res);
    expect(seen.aborted).toBe(false);
    const last = events.at(-1)!;
    expect(last.type).toBe("result");
    if (last.type === "result") {
      expect(last.result.meta.mode).toBe("live");
      // The fake model returned nothing; the time check still finds bedtime.
      expect(last.result.findings.map((f) => f.origin)).toEqual(["time-check"]);
    }
  });
});
