/**
 * The contract between the model (step 2) and our deterministic code
 * (steps 3-7). The model proposes; this schema is the only shape it is
 * allowed to propose in. It is sent to the API as a structured-output
 * JSON schema and re-validated on our side.
 */
import { z } from "zod";
import { CONTRADICTION_TYPES, TOPICS } from "./types";

export const CandidateSchema = z.object({
  qa_id_1: z
    .string()
    .describe("Id of the Q/A pair in Deposition A, exactly as given, e.g. \"A-Q4\"."),
  qa_id_2: z
    .string()
    .describe("Id of the Q/A pair in Deposition B, exactly as given, e.g. \"B-Q5\"."),
  quote_1: z
    .string()
    .describe("Verbatim substring of the ANSWER in qa_id_1. Copy exactly; do not paraphrase or add words."),
  quote_2: z
    .string()
    .describe("Verbatim substring of the ANSWER in qa_id_2. Copy exactly; do not paraphrase or add words."),
  proposed_type: z.enum(CONTRADICTION_TYPES),
  topic: z.enum(TOPICS),
  bridge: z
    .string()
    .describe(
      "The assumption under which both statements cannot be true. Required for inferential. For direct, name the shared fact. For false_positive, say why both can be true.",
    ),
  explanation: z
    .string()
    .describe("One plain-English sentence a trial lawyer can read aloud."),
});

export const DetectionSchema = z.object({
  candidates: z.array(CandidateSchema),
});

export type Candidate = z.infer<typeof CandidateSchema>;

/** A candidate plus who proposed it: the model, or a deterministic check. */
export type ProposedCandidate = Candidate & { origin?: "model" | "time-check" };
