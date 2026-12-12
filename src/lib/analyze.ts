/**
 * The whole pipeline, end to end, with progress callbacks. The route
 * handler streams these events to the browser; tests call it directly.
 */
import type { Candidate, ProposedCandidate } from "@/lib/domain/candidates";
import { depositionLabel } from "@/lib/domain/labels";
import type {
  AnalysisResult,
  AnalyzeEvent,
  AnalyzeRequest,
  ErrorCode,
} from "@/lib/domain/types";
import { DetectError, type DetectOptions, detectCandidates } from "@/lib/llm/detect";
import demoFixture from "@/lib/llm/demo-fixture.json";
import { hedgeDrift } from "@/lib/pipeline/hedge-drift";
import { evaluateCandidates } from "@/lib/pipeline/index";
import { resolveCaseInfo } from "@/lib/pipeline/case-info";
import { parseTranscript } from "@/lib/pipeline/parse";
import { timeCheckCandidates } from "@/lib/pipeline/time-check";
import { isSampleInput } from "@/lib/sample";
import { DetectionSchema } from "@/lib/domain/candidates";

export class AnalysisError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AnalysisError";
  }
}

export type Detector =
  | { mode: "live"; options: DetectOptions }
  | { mode: "demo" };

type Emit = (event: AnalyzeEvent) => void;

export function loadDemoCandidates(): Candidate[] {
  return DetectionSchema.parse({ candidates: demoFixture.candidates }).candidates;
}

export async function runAnalysis(req: AnalyzeRequest, detector: Detector, emit: Emit = () => {}): Promise<AnalysisResult> {
  const started = Date.now();

  // Step 1 - parse.
  emit({ type: "progress", step: "parse", status: "active" });
  const a = parseTranscript(req.a.text, "A");
  const b = parseTranscript(req.b.text, "B");
  const empty = [a.pairs.length === 0 ? "Deposition A" : null, b.pairs.length === 0 ? "Deposition B" : null].filter(Boolean);
  if (empty.length > 0) {
    throw new AnalysisError(
      "no_pairs",
      `No question-and-answer pairs found in ${empty.join(" and ")}. Each question must start with "Q:" and each answer with "A:" on its own line.`,
    );
  }
  const caseInfo = resolveCaseInfo({ a: req.a, b: req.b }, a, b);
  emit({
    type: "progress",
    step: "parse",
    status: "done",
    detail: `${a.pairs.length} + ${b.pairs.length} Q/A pairs`,
  });

  // Step 2 - detect candidates.
  emit({ type: "progress", step: "detect", status: "active" });
  let candidates: Candidate[];
  let model: string;
  let attempts = 0;
  if (detector.mode === "demo") {
    if (!isSampleInput(req.a.text, req.b.text)) {
      throw new AnalysisError(
        "demo_mismatch",
        "Demo mode can only analyse the bundled sample transcripts. Add an OPENAI_API_KEY or ANTHROPIC_API_KEY to your .env file to analyse your own.",
      );
    }
    candidates = loadDemoCandidates();
    model = "demo fixture (recorded)";
  } else {
    try {
      const out = await detectCandidates(
        { a, b, meta: { a: caseInfo.a, b: caseInfo.b } },
        detector.options,
      );
      candidates = out.candidates;
      model = out.model;
      attempts = out.attempts;
    } catch (err) {
      if (err instanceof DetectError) throw new AnalysisError(err.code, err.message);
      throw err;
    }
  }
  const fromModel: ProposedCandidate[] = candidates.map((c) => ({ ...c, origin: "model" as const }));
  const fromTimeCheck = timeCheckCandidates(a, b, fromModel);
  const proposed = [...fromModel, ...fromTimeCheck];
  emit({
    type: "progress",
    step: "detect",
    status: "done",
    detail: `${proposed.length} candidates${fromTimeCheck.length ? `, ${fromTimeCheck.length} from the time check` : ""}`,
  });

  // Steps 3-7 - verify, extract, reclassify, score, order.
  emit({ type: "progress", step: "verify", status: "active" });
  const evaluated = evaluateCandidates({ a, b, keyEntities: req.keyEntities }, proposed);
  const rejected = evaluated.dismissed.filter((d) => d.reason === "quote_not_found").length;
  emit({
    type: "progress",
    step: "verify",
    status: "done",
    detail: rejected ? `${rejected} unverifiable quote${rejected > 1 ? "s" : ""} rejected` : "All quotes verified",
  });

  emit({ type: "progress", step: "score", status: "active" });
  const drift = hedgeDrift(a, b, {
    a: depositionLabel("A", caseInfo.a.date),
    b: depositionLabel("B", caseInfo.b.date),
  });
  emit({ type: "progress", step: "score", status: "done" });

  return {
    case: caseInfo,
    keyEntities: evaluated.keyEntities,
    findings: evaluated.findings,
    dismissed: evaluated.dismissed,
    hedgeDrift: drift,
    transcripts: { a, b },
    meta: {
      mode: detector.mode,
      model,
      latencyMs: Date.now() - started,
      llmAttempts: attempts,
      candidates: proposed.length,
      setAside: evaluated.setAside,
      accounting: evaluated.accounting,
      analyzedAt: new Date().toISOString(),
    },
  };
}
