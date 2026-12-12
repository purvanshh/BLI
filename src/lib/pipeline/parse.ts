/**
 * Step 1 (deterministic): split a plain-text transcript into Q/A pairs.
 *
 * Accepts the common plain-text conventions: "Q:", "Q.", "Q " and
 * "QUESTION:" (same for A). Lines that do not start a new Q or A are
 * continuation lines and are appended to whatever came before.
 * Court-reporter page:line format is a deliberate non-goal.
 */
import type { ParsedTranscript, QAPair, Side } from "@/lib/domain/types";
import { foldPunctuation } from "./text";

const Q_RE = /^\s*(?:Q|QUESTION)\s*[:.)]\s*(.*)$|^\s*Q\s+(\S.*)$/i;
const A_RE = /^\s*(?:A|ANSWER)\s*[:.)]\s*(.*)$/i;

export const MAX_PAIRS = 400;

export function parseTranscript(raw: string, side: Side): ParsedTranscript {
  const text = foldPunctuation(raw.replace(/\r\n?/g, "\n"));
  const lines = text.split("\n");
  const warnings: string[] = [];
  const headerLines: string[] = [];

  type Draft = { question: string; answer: string | null };
  const drafts: Draft[] = [];
  let mode: "header" | "q" | "a" = "header";
  let orphanAnswers = 0;

  for (const line of lines) {
    const q = line.match(Q_RE);
    const a = q ? null : line.match(A_RE);
    if (q) {
      drafts.push({ question: (q[1] ?? q[2] ?? "").trim(), answer: null });
      mode = "q";
    } else if (a) {
      const current = drafts.at(-1);
      if (!current) {
        orphanAnswers++;
        continue;
      }
      if (current.answer !== null) {
        // Second A: for the same Q - treat as a continuation of the answer.
        current.answer = `${current.answer} ${(a[1] ?? "").trim()}`.trim();
      } else {
        current.answer = (a[1] ?? "").trim();
      }
      mode = "a";
    } else if (line.trim()) {
      const current = drafts.at(-1);
      if (mode === "header" || !current) headerLines.push(line.trim());
      else if (mode === "q") current.question = `${current.question} ${line.trim()}`.trim();
      else current.answer = `${current.answer ?? ""} ${line.trim()}`.trim();
    }
  }

  if (orphanAnswers > 0) {
    warnings.push(
      `${orphanAnswers} answer${orphanAnswers > 1 ? "s" : ""} appeared before any question and ${orphanAnswers > 1 ? "were" : "was"} ignored.`,
    );
  }

  const unanswered = drafts.filter((d) => !d.answer).length;
  if (unanswered > 0) {
    warnings.push(
      `${unanswered} question${unanswered > 1 ? "s have" : " has"} no answer and will not be compared.`,
    );
  }

  const usable = drafts.filter((d) => d.answer);
  if (usable.length > MAX_PAIRS) {
    warnings.push(`Only the first ${MAX_PAIRS} Q/A pairs are analysed.`);
  }

  const pairs: QAPair[] = [];
  let number = 0;
  for (const d of drafts) {
    number++;
    if (!d.answer) continue;
    if (pairs.length >= MAX_PAIRS) break;
    pairs.push({ id: `${side}-Q${number}`, side, number, question: d.question, answer: d.answer });
  }

  return { side, header: headerLines.join("\n"), pairs, warnings };
}

/**
 * Pull "Deposition of <Name> — <Date>" style captions out of the header
 * so the form can prefill witness and date. Best effort only.
 */
export function readCaption(header: string): { witness: string | null; date: string | null } {
  header = foldPunctuation(header);
  const DATE =
    /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/i;
  const dateMatch = header.match(DATE);
  const firstLine = header.split("\n").find((l) => l.trim()) ?? "";
  const after = firstLine.match(/deposition of\s+(.+)$/i)?.[1] ?? null;
  let witness: string | null = null;
  if (after) {
    // The name ends where the date, or a separator before it, begins:
    // "Elena Marsh, February 6, 2024", "Marcus Webb - March 14, 2023".
    const cut = after.search(DATE);
    witness = (cut >= 0 ? after.slice(0, cut) : after)
      .replace(/(?:\s+(?:taken|dated|on))+\s*$/i, "")
      .replace(/[\s,;:-]+$/, "")
      .trim();
    if (!witness) witness = null;
  }
  return { witness, date: dateMatch ? dateMatch[0].trim() : null };
}
