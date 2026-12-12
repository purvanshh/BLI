/**
 * npm run eval
 *
 * Runs the live model on the sample plus two synthetic transcript pairs,
 * pushes the output through the same deterministic pipeline the app uses,
 * and prints precision and recall per type against the answer keys.
 *
 * Requires OPENAI_API_KEY or ANTHROPIC_API_KEY (read from the environment or .env).
 */
import { ALL_KEYS, type AnswerKey } from "../eval/answer-keys";
import { REVIEWER_DATASETS } from "../eval/reviewer-datasets";
import { runAnalysis } from "@/lib/analyze";
import { groupDismissals } from "@/lib/memo";
import { getConfig } from "@/lib/llm/env";
import { createProvider } from "@/lib/llm/providers";
import type { AnalysisResult, ContradictionType } from "@/lib/domain/types";

try {
  process.loadEnvFile?.(".env");
} catch {
  // No .env file - rely on the environment.
}

const config = getConfig();
if (config.mode !== "live") {
  console.error("npm run eval needs OPENAI_API_KEY or ANTHROPIC_API_KEY (in .env or the environment). The offline golden test runs with `npm test`.");
  process.exit(1);
}
const provider = createProvider(config);

type Triple = `${string}|${string}|${ContradictionType}`;
const TYPES: ContradictionType[] = ["direct", "inferential", "false_positive"];

/**
 * What the tool claims: findings, and the false positives it lists for
 * audit. Set-aside rows (different questions, repeated answers, pairs that
 * do not conflict on their own) are listed too, but they are not claimed
 * as judged false positives, so they are not scored as predictions.
 */
function predicted(result: AnalysisResult): Triple[] {
  const out: Triple[] = result.findings.map((f) => `${f.a.qaId}|${f.b.qaId}|${f.type}` as Triple);
  for (const d of groupDismissals(result.dismissed).audit) out.push(`${d.a.qaId}|${d.b.qaId}|false_positive`);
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
    { mode: "live", options: { provider, timeoutMs: 180_000, samples: config.samples } },
  );
  const preds = predicted(result);
  const gold = key.items.filter((i) => !i.optional).map((i) => `${i.a}|${i.b}|${i.type}` as Triple);
  const optional = new Set(key.items.filter((i) => i.optional).map((i) => `${i.a}|${i.b}`));
  const remaining = [...gold];
  const rows: string[] = [];

  // An arguable item matches any of its accepted types; it is scored under its key type.
  const accepts = (p: Triple, g: Triple) => {
    if (p === g) return true;
    const [pa, pb, pt] = p.split("|");
    const item = key.items.find((i) => `${i.a}|${i.b}|${i.type}` === g);
    return !!item && item.a === pa && item.b === pb && (item.alsoAccept ?? []).includes(pt as ContradictionType);
  };
  for (const p of new Set(preds)) {
    if (optional.has(p.split("|").slice(0, 2).join("|"))) {
      rows.push(`  ok    ${p} (optional)`);
      continue;
    }
    const type = p.split("|")[2] as ContradictionType;
    totals[type].pred++;
    let idx = remaining.indexOf(p);
    if (idx < 0) idx = remaining.findIndex((g) => accepts(p, g));
    if (idx >= 0 && remaining[idx] !== p) {
      // Count the hit under the key's own type so precision and recall stay comparable.
      totals[type].pred--;
      totals[remaining[idx].split("|")[2] as ContradictionType].pred++;
      totals[remaining[idx].split("|")[2] as ContradictionType].tp++;
      rows.push(`  ok    ${p} (accepted for ${remaining[idx]})`);
      remaining.splice(idx, 1);
      continue;
    }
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

  const surfaced = [...result.findings, ...groupDismissals(result.dismissed).audit];
  const setAside = groupDismissals(result.dismissed).setAside.length;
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

  console.log(`\n${key.name}  (${((Date.now() - started) / 1000).toFixed(1)}s, ${result.meta.candidates} candidates, ${setAside} set aside, ${result.meta.llmAttempts} attempt(s))`);
  console.log(rows.sort().join("\n"));
}

console.log(`Provider: ${config.provider} · model: ${config.model} · effort: ${config.effort ?? "model default"} · passes: ${config.samples}`);
for (const key of [...ALL_KEYS, ...REVIEWER_DATASETS]) {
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
