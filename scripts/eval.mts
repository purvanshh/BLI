/**
 * npm run eval
 *
 * Runs the live model on the sample plus two synthetic transcript pairs,
 * pushes the output through the same deterministic pipeline the app uses,
 * and prints precision and recall per type against the answer keys.
 *
 * Requires OPENAI_API_KEY (read from the environment or .env).
 */
import OpenAI from "openai";
import { ALL_KEYS, type AnswerKey } from "../eval/answer-keys";
import { runAnalysis } from "@/lib/analyze";
import type { ReasoningEffort } from "@/lib/llm/detect";
import type { AnalysisResult, ContradictionType } from "@/lib/domain/types";

try {
  process.loadEnvFile?.(".env");
} catch {
  // No .env file - rely on the environment.
}

const apiKey = process.env.OPENAI_API_KEY?.trim();
if (!apiKey) {
  console.error("npm run eval needs OPENAI_API_KEY (in .env or the environment). The offline golden test runs with `npm test`.");
  process.exit(1);
}
const model = process.env.OPENAI_MODEL?.trim() || "gpt-5.4-mini";
const effort = (process.env.OPENAI_REASONING_EFFORT?.trim() as ReasoningEffort | undefined) || "medium";
const client = new OpenAI({ apiKey });

type Triple = `${string}|${string}|${ContradictionType}`;
const TYPES: ContradictionType[] = ["direct", "inferential", "false_positive"];

function predicted(result: AnalysisResult): Triple[] {
  const out: Triple[] = result.findings.map((f) => `${f.a.qaId}|${f.b.qaId}|${f.type}` as Triple);
  for (const d of result.dismissed) {
    if (d.reason === "quote_not_found" || d.reason === "invalid_pair") continue;
    out.push(`${d.a.qaId}|${d.b.qaId}|false_positive`);
  }
  return out;
}

const totals = Object.fromEntries(TYPES.map((t) => [t, { tp: 0, pred: 0, gold: 0 }])) as Record<
  ContradictionType,
  { tp: number; pred: number; gold: number }
>;
let violations = 0;

async function evalOne(key: AnswerKey) {
  const started = Date.now();
  const result = await runAnalysis(
    { a: key.a, b: key.b, keyEntities: key.keyEntities },
    { mode: "live", options: { client, model, effort, timeoutMs: 180_000 } },
  );
  const preds = predicted(result);
  const gold = key.items.map((i) => `${i.a}|${i.b}|${i.type}` as Triple);
  const remaining = [...gold];
  const rows: string[] = [];

  for (const p of new Set(preds)) {
    const type = p.split("|")[2] as ContradictionType;
    totals[type].pred++;
    const idx = remaining.indexOf(p);
    if (idx >= 0) {
      totals[type].tp++;
      remaining.splice(idx, 1);
      rows.push(`  ok    ${p}`);
    } else {
      rows.push(`  extra ${p}`);
    }
  }
  for (const g of gold) totals[g.split("|")[2] as ContradictionType].gold++;
  for (const m of remaining) rows.push(`  miss  ${m}`);

  const surfaced = [
    ...result.findings,
    ...result.dismissed.filter((d) => d.reason !== "quote_not_found" && d.reason !== "invalid_pair"),
  ];
  for (const nf of key.notFindings) {
    const hit = surfaced.some(
      (x) =>
        x.a.qaId === nf.a &&
        (!nf.b || x.b.qaId === nf.b) &&
        (!nf.quote || nf.quote.test(`${x.a.quote} ${x.b.quote}`)),
    );
    if (hit) {
      violations++;
      rows.push(`  VIOLATION  ${nf.a}${nf.b ? `/${nf.b}` : ""} surfaced: ${nf.note}`);
    }
  }

  console.log(`\n${key.name}  (${((Date.now() - started) / 1000).toFixed(1)}s, ${result.meta.candidates} candidates, ${result.meta.llmAttempts} attempt(s))`);
  console.log(rows.sort().join("\n"));
}

console.log(`Model: ${model} · effort: ${effort}`);
for (const key of ALL_KEYS) {
  try {
    await evalOne(key);
  } catch (err) {
    console.error(`\n${key.name}: FAILED - ${err instanceof Error ? err.message : String(err)}`);
  }
}

const pct = (n: number, d: number) => (d === 0 ? "  n/a" : `${((100 * n) / d).toFixed(0).padStart(4)}%`);
console.log("\nType             Precision  Recall   (tp / predicted / gold)");
for (const t of TYPES) {
  const x = totals[t];
  console.log(`${t.padEnd(16)} ${pct(x.tp, x.pred)}     ${pct(x.tp, x.gold)}    (${x.tp} / ${x.pred} / ${x.gold})`);
}
console.log(`\nMust-not-appear violations: ${violations}`);
