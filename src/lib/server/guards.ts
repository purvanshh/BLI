/**
 * Request guards for the public analyze endpoint. The endpoint has no
 * login (a PRD non-goal), so anyone who can reach it can spend the
 * operator's model quota and server memory. These limits bound both.
 * State is in-process: correct for the single-process Docker deployment;
 * a multi-instance deployment should move it to a shared store.
 */

export class BodyTooLargeError extends Error {}

/**
 * Read a request body as text, aborting once it exceeds `maxBytes`.
 * Never trusts Content-Length: a chunked body without one is still capped.
 */
export async function readBodyCapped(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError();
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

export interface RateLimiterOptions {
  /** Requests allowed per client per window. */
  perClient: number;
  windowMs: number;
  /** Live analyses allowed to run at once across all clients. */
  maxConcurrent: number;
}

export type Admission =
  | { ok: true; release: () => void }
  | { ok: false; reason: "client_rate" | "busy"; retryAfterSec: number };

export function createRateLimiter(opts: RateLimiterOptions, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  let running = 0;

  return {
    admit(clientKey: string): Admission {
      const t = now();
      const recent = (hits.get(clientKey) ?? []).filter((x) => t - x < opts.windowMs);
      if (recent.length >= opts.perClient) {
        hits.set(clientKey, recent);
        return { ok: false, reason: "client_rate", retryAfterSec: Math.ceil((opts.windowMs - (t - recent[0])) / 1000) };
      }
      if (running >= opts.maxConcurrent) return { ok: false, reason: "busy", retryAfterSec: 15 };
      recent.push(t);
      hits.set(clientKey, recent);
      // Keep the map bounded under many distinct clients.
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.every((x) => t - x >= opts.windowMs)) hits.delete(k);
      }
      running++;
      let released = false;
      return {
        ok: true,
        release: () => {
          if (!released) {
            released = true;
            running--;
          }
        },
      };
    },
  };
}

/**
 * Best-effort client key. Forwarded headers are client-controlled unless a
 * trusted proxy sets them, which is why the global concurrency cap (not
 * this key) is the hard bound on spend.
 */
export function clientKey(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || request.headers.get("x-real-ip")?.trim() || "local";
}
