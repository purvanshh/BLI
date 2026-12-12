/**
 * Who testified and when. The transcript's own caption ("Deposition of
 * Marcus Webb — September 9, 2023") is the source of truth: a wrong
 * witness or date on a cross-examination memo would have the lawyer cite
 * the wrong session. The form fields only fill a gap when a transcript
 * has no caption, and any disagreement is reported, never silently used.
 */
import { shortDate } from "@/lib/domain/labels";
import type { CaseInfo, CaseSide, ParsedTranscript, Side } from "@/lib/domain/types";
import { readCaption } from "./parse";

const sameName = (x: string, y: string) => x.trim().toLowerCase().replace(/\s+/g, " ") === y.trim().toLowerCase().replace(/\s+/g, " ");
const sameDate = (x: string, y: string) => shortDate(x).toLowerCase() === shortDate(y).toLowerCase();

function resolveSide(side: Side, form: { witness: string; date: string }, t: ParsedTranscript, notes: string[]): CaseSide {
  const cap = readCaption(t.header);
  const label = `Deposition ${side}`;
  const pick = (
    field: "witness" | "date",
    caption: string | null,
    entered: string,
    same: (x: string, y: string) => boolean,
  ): { value: string; from: CaseSide["witnessFrom"] } => {
    const typed = entered.trim();
    if (caption) {
      if (typed && !same(typed, caption)) {
        notes.push(
          `${label}: the form said “${typed}”, but the transcript's caption gives ${field === "witness" ? "the witness as" : "the date as"} “${caption}”. The caption is used.`,
        );
      }
      return { value: caption, from: "transcript" };
    }
    if (typed) return { value: typed, from: "form" };
    return { value: "", from: "none" };
  };
  const w = pick("witness", cap.witness, form.witness, sameName);
  const d = pick("date", cap.date, form.date, sameDate);
  return { witness: w.value, date: d.value, witnessFrom: w.from, dateFrom: d.from };
}

export function resolveCaseInfo(
  form: { a: { witness: string; date: string }; b: { witness: string; date: string } },
  a: ParsedTranscript,
  b: ParsedTranscript,
): CaseInfo {
  const notes: string[] = [];
  const sa = resolveSide("A", form.a, a, notes);
  const sb = resolveSide("B", form.b, b, notes);
  if (sa.witness && sb.witness && !sameName(sa.witness, sb.witness)) {
    notes.push(
      `The depositions name different witnesses (“${sa.witness}” and “${sb.witness}”). Contradictions only make sense for one witness; check both transcripts.`,
    );
  }
  if (sa.date && sb.date && sameDate(sa.date, sb.date)) {
    notes.push(`Both depositions carry the same date (${shortDate(sa.date)}). Check that these are two different sessions.`);
  }
  return { a: sa, b: sb, witness: sa.witness || sb.witness, notes };
}
