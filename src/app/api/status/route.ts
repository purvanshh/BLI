/**
 * GET /api/status - tells the UI whether it is running live or in demo
 * mode, and which model is configured. Never exposes the key itself.
 */
import { connection } from "next/server";
import { getConfig } from "@/lib/config";

export async function GET() {
  // Read env at request time, not at build time.
  await connection();
  const config = getConfig();
  return Response.json(
    { mode: config.mode, provider: config.mode === "live" ? config.provider : null, model: config.mode === "live" ? config.model : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
