/**
 * npm run record-demo
 *
 * Re-records the demo-mode fixture: runs step 2 (candidate detection)
 * against the live model on the sample transcripts and writes the raw
 * candidates to src/lib/llm/demo-fixture.json. Run `npm test` afterwards;
 * if the golden test fails, the model's raw output changed and the diff
 * shows exactly which candidates moved.
 */
import { writeFileSync } from "node:fs";
import { detectCandidates } from "@/lib/llm/detect";
import { getConfig } from "@/lib/llm/env";
import { createProvider } from "@/lib/llm/providers";
import { parseTranscript } from "@/lib/pipeline/parse";
import { SAMPLE } from "@/lib/sample";

try {
  process.loadEnvFile?.(".env");
} catch {
  // No .env file.
}

const config = getConfig();
if (config.mode !== "live") {
  console.error("record-demo needs OPENAI_API_KEY or ANTHROPIC_API_KEY.");
  process.exit(1);
}

const out = await detectCandidates(
  {
    a: parseTranscript(SAMPLE.a.text, "A"),
    b: parseTranscript(SAMPLE.b.text, "B"),
    meta: { a: { witness: SAMPLE.a.witness, date: SAMPLE.a.date }, b: { witness: SAMPLE.b.witness, date: SAMPLE.b.date } },
  },
  { provider: createProvider(config), timeoutMs: 180_000, samples: config.samples },
);

writeFileSync(
  "src/lib/llm/demo-fixture.json",
  `${JSON.stringify(
    {
      _note: `Recorded step-2 response from ${out.model} on ${new Date().toISOString().slice(0, 10)}. Steps 3-7 run live on it in demo mode.`,
      model: out.model,
      candidates: out.candidates,
    },
    null,
    2,
  )}\n`,
);
console.log(`Recorded ${out.candidates.length} candidates from ${out.model}.`);
