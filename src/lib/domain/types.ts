/**
 * Shared domain types and the API contract between the browser and
 * POST /api/analyze. Everything the server sends back is described here,
 * so the UI never has to guess at shapes.
 */
import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Input                                                              */
/* ------------------------------------------------------------------ */

export const MAX_TRANSCRIPT_CHARS = 60_000;
export const MAX_KEY_ENTITIES_CHARS = 1_000;

export const DepositionInputSchema = z.object({
  witness: z.string().trim().max(120).default(""),
  date: z.string().trim().max(60).default(""),
  text: z
    .string()
    .max(MAX_TRANSCRIPT_CHARS, {
      message: `Transcript is longer than ${MAX_TRANSCRIPT_CHARS.toLocaleString()} characters. Split it and analyse the relevant section.`,
    }),
});

export const AnalyzeRequestSchema = z.object({
  a: DepositionInputSchema,
  b: DepositionInputSchema,
  keyEntities: z.string().max(MAX_KEY_ENTITIES_CHARS).default(""),
});
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

/* ------------------------------------------------------------------ */
/* Parsed transcripts                                                 */
/* ------------------------------------------------------------------ */

export type Side = "A" | "B";

export interface QAPair {
  /** Stable id used everywhere, e.g. "A-Q4". */
  id: string;
  side: Side;
  /** 1-based question number within its deposition. */
  number: number;
  question: string;
  answer: string;
}

export interface ParsedTranscript {
  side: Side;
  /** Free text that preceded the first Q: line (caption, appearances). */
  header: string;
  pairs: QAPair[];
  warnings: string[];
}

/* ------------------------------------------------------------------ */
/* Classification + scoring                                           */
/* ------------------------------------------------------------------ */

export const CONTRADICTION_TYPES = ["direct", "inferential", "false_positive"] as const;
export type ContradictionType = (typeof CONTRADICTION_TYPES)[number];

export const TOPICS = ["location", "time", "people", "objects", "other"] as const;
export type Topic = (typeof TOPICS)[number];

export type Severity = "high" | "medium" | "low";
export type ConfidenceBand = "strong" | "moderate" | "weak";

export type DismissalReason =
  | "within_tolerance"
  | "compatible"
  | "no_bridge"
  | "quote_not_found"
  | "invalid_pair"
  // Set aside: judged, listed separately so the audit list stays readable.
  | "different_questions"
  | "repeated"
  | "weak_support";

export interface ScoreFactor {
  /** Single-letter code from the scoring model: B, Q, A, S, T, H, P. */
  code: string;
  label: string;
  points: number;
  detail: string;
}

export interface Citation {
  qaId: string;
  side: Side;
  number: number;
  quote: string;
  /** Character range of the quote inside the answer, for highlighting. */
  span: { start: number; end: number } | null;
  /** Token-overlap ratio between the model's quote and the transcript (0-1). */
  matchRatio: number;
  /** Set when the model cited the wrong question and we re-attributed it. */
  correctedFrom?: string;
}

export interface Override {
  rule: string;
  from: ContradictionType;
  to: ContradictionType;
  detail: string;
}

export interface Features {
  hedges: { a: string[]; b: string[] };
  absolutes: { a: string[]; b: string[] };
  negated: { a: boolean; b: boolean };
  times: { a: string[]; b: string[] };
  timeGapMinutes: number | null;
  toleranceMinutes: number | null;
  questionSimilarity: number;
  /** Content words the two full Q/A pairs share (relatedness beyond the questions). */
  sharedTerms: number;
  /**
   * The same yes/no question answered both ways: the questions share a
   * topic word and one answer opens "No", the other "Yes" ("Did you leave
   * the depot?" / "Did you step away from the depot?").
   */
  polarityFlip: boolean;
  scope: { a: string | null; b: string | null };
  keyEntities: string[];
}

/** Another pair of answers backing the same contradiction. */
export interface SupportingPair {
  a: Citation;
  b: Citation;
  type: "direct" | "inferential";
  confidence: number;
}

export interface Finding {
  id: string;
  /**
   * Other answer pairs that share a quote with this finding: the same
   * contradiction seen from another answer ("drove straight home" and
   * "didn't stop anywhere" against "stopped at the gas station").
   */
  support: SupportingPair[];
  /** Who proposed the pair: the model, or the deterministic time check. */
  origin: "model" | "time-check";
  type: Exclude<ContradictionType, "false_positive">;
  proposedType: ContradictionType;
  topic: Topic;
  severity: Severity;
  severityReason: string;
  confidence: number;
  band: ConfidenceBand;
  factors: ScoreFactor[];
  a: Citation;
  b: Citation;
  bridge: string | null;
  explanation: string;
  overrides: Override[];
  features: Features;
}

export interface Dismissed {
  id: string;
  origin: "model" | "time-check";
  reason: DismissalReason;
  reasonLabel: string;
  detail: string;
  proposedType: ContradictionType;
  topic: Topic;
  a: Citation;
  b: Citation;
  explanation: string;
}

export interface HedgeDrift {
  a: { answers: number; hedges: number; perAnswer: number; answersWithHedges: number };
  b: { answers: number; hedges: number; perAnswer: number; answersWithHedges: number };
  /** Plain-language one-liner, or null when the change is not notable. */
  note: string | null;
  direction: "up" | "down" | "flat";
}

export interface CaseSide {
  witness: string;
  date: string;
  /** Where each value came from: the transcript's caption wins over the form. */
  witnessFrom: "transcript" | "form" | "none";
  dateFrom: "transcript" | "form" | "none";
}

export interface CaseInfo {
  a: CaseSide;
  b: CaseSide;
  /** The witness name to show: A's, else B's. */
  witness: string;
  /** Disagreements between the form and the transcripts, in plain words. */
  notes: string[];
}

export interface Accounting {
  candidates: number;
  findings: number;
  /** Pairs folded into a finding as supporting evidence. */
  supporting: number;
  /** The same pair proposed twice. */
  duplicates: number;
  dismissed: number;
  /** Compatible pairs that answer different questions, or repeat an answer. */
  setAside: number;
  /** Proposals beyond the per-analysis cap. */
  overCap: number;
  /**
   * Pairings the model called compatible between answers that share
   * nothing: no question overlap, no topical word, not both places. Not
   * judged, so not listed ("One sister, Dana" vs "my brother's pickup").
   */
  unrelated: number;
}

export interface AnalysisMeta {
  mode: "live" | "demo";
  model: string;
  latencyMs: number;
  llmAttempts: number;
  candidates: number;
  /** Compatible pairs set aside as unrelated or repeated answers. */
  setAside: number;
  /** Where every candidate went, so none disappears without a trace. */
  accounting: Accounting;
  analyzedAt: string;
}

export interface AnalysisResult {
  case: CaseInfo;
  /** Key people and places used for severity. */
  keyEntities: { entered: string[]; detected: string[] };
  findings: Finding[];
  dismissed: Dismissed[];
  hedgeDrift: HedgeDrift;
  transcripts: { a: ParsedTranscript; b: ParsedTranscript };
  meta: AnalysisMeta;
}

/* ------------------------------------------------------------------ */
/* Streaming protocol (NDJSON over POST /api/analyze)                 */
/* ------------------------------------------------------------------ */

export const PIPELINE_STEPS = ["parse", "detect", "verify", "score"] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];

export type AnalyzeEvent =
  | { type: "progress"; step: PipelineStep; status: "active" | "done"; detail?: string }
  | { type: "result"; result: AnalysisResult }
  | { type: "error"; code: ErrorCode; message: string };

export type ErrorCode =
  | "invalid_input"
  | "no_pairs"
  | "demo_mismatch"
  | "auth"
  | "rate_limited"
  | "model_invalid"
  | "model_refused"
  | "timeout"
  | "upstream"
  | "internal";
