/**
 * Regression tests for the security review: request size, quota spend,
 * and CPU bounds on attacker-controlled input.
 */
import { describe, expect, it } from "vitest";
import type { Candidate } from "@/lib/domain/candidates";
import { evaluateCandidates, MAX_CANDIDATES } from "@/lib/pipeline/index";
import { parseTranscript } from "@/lib/pipeline/parse";
import { matchQuote } from "@/lib/pipeline/verify";
import { BodyTooLargeError, createRateLimiter, readBodyCapped } from "@/lib/server/guards";
import { SAMPLE } from "@/lib/sample";

function chunkedRequest(totalBytes: number): Request {
  const chunk = new Uint8Array(16_384).fill(97);
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (sent >= totalBytes) return c.close();
      sent += chunk.byteLength;
      c.enqueue(chunk);
    },
  });
  // No Content-Length: the size is only discoverable by reading.
  return new Request("http://localhost/api/analyze", { method: "POST", body, duplex: "half" } as RequestInit);
}

describe("readBodyCapped", () => {
  it("rejects an oversized chunked body without a Content-Length", async () => {
    await expect(readBodyCapped(chunkedRequest(5_000_000), 200_000)).rejects.toBeInstanceOf(BodyTooLargeError);
  });
  it("rejects early on a declared oversized Content-Length", async () => {
    const req = new Request("http://localhost", { method: "POST", body: "x", headers: { "content-length": "999999999" } });
    await expect(readBodyCapped(req, 200_000)).rejects.toBeInstanceOf(BodyTooLargeError);
  });
  it("reads a normal body", async () => {
    const req = new Request("http://localhost", { method: "POST", body: '{"ok":true}' });
    expect(await readBodyCapped(req, 200_000)).toBe('{"ok":true}');
  });
});

describe("rate limiter", () => {
  it("limits each client per window and releases capacity", () => {
    let t = 0;
    const rl = createRateLimiter({ perClient: 2, windowMs: 60_000, maxConcurrent: 10 }, () => t);
    const a = rl.admit("1.1.1.1");
    const b = rl.admit("1.1.1.1");
    const c = rl.admit("1.1.1.1");
    expect(a.ok && b.ok).toBe(true);
    expect(c).toMatchObject({ ok: false, reason: "client_rate" });
    expect(rl.admit("2.2.2.2").ok).toBe(true);
    t = 61_000;
    expect(rl.admit("1.1.1.1").ok).toBe(true);
  });

  it("caps concurrent live analyses globally, regardless of client key", () => {
    const rl = createRateLimiter({ perClient: 100, windowMs: 60_000, maxConcurrent: 2 });
    const first = rl.admit("a");
    rl.admit("b");
    expect(rl.admit("spoofed-c")).toMatchObject({ ok: false, reason: "busy" });
    if (first.ok) {
      first.release();
      first.release(); // Idempotent.
    }
    expect(rl.admit("d").ok).toBe(true);
    expect(rl.admit("e").ok).toBe(false);
  });
});

describe("verifier CPU bound", () => {
  it("finishes quickly on a huge answer and a long non-matching quote", () => {
    const answer = Array.from({ length: 10_000 }, (_, i) => `w${i % 97}`).join(" ");
    const quote = Array.from({ length: 2_000 }, (_, i) => `q${i % 89}`).join(" ");
    const t0 = performance.now();
    const m = matchQuote(quote, answer);
    expect(performance.now() - t0).toBeLessThan(1_000);
    expect(m.ratio).toBeLessThan(0.9);
  });

  it("still verifies a long exact quote via the fast path", () => {
    const answer = Array.from({ length: 10_000 }, (_, i) => `w${i}`).join(" ");
    const quote = Array.from({ length: 1_500 }, (_, i) => `w${i + 4000}`).join(" ");
    expect(matchQuote(quote, answer).ratio).toBe(1);
  });
});

describe("candidate cap", () => {
  it("ignores model output beyond the cap", () => {
    const a = parseTranscript(SAMPLE.a.text, "A");
    const b = parseTranscript(SAMPLE.b.text, "B");
    const many: Candidate[] = Array.from({ length: 500 }, (_, i) => ({
      qa_id_1: "A-Q1",
      qa_id_2: "B-Q1",
      quote_1: `invented quote ${i}`,
      quote_2: "I went out briefly",
      proposed_type: "direct",
      topic: "location",
      bridge: "x",
      explanation: "x",
    }));
    const out = evaluateCandidates({ a, b, keyEntities: "" }, many);
    expect(out.findings.length + out.dismissed.length).toBe(MAX_CANDIDATES);
  });
});
