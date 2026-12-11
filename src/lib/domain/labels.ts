/**
 * Human labels for depositions and citations, shared by the UI, the
 * exported memo and the server-side notes so they always agree.
 */
import type { Side } from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "March 14, 2023" -> "Mar 14, 2023"; anything unparseable is returned trimmed. */
export function shortDate(date: string): string {
  const trimmed = date.trim();
  if (!trimmed) return "";
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${MONTHS[+iso[2] - 1] ?? iso[2]} ${+iso[3]}, ${iso[1]}`;
  const m = trimmed.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const idx = MONTHS.findIndex((x) => m[1].toLowerCase().startsWith(x.toLowerCase()));
    if (idx >= 0) return `${MONTHS[idx]} ${+m[2]}, ${m[3]}`;
  }
  return trimmed;
}

/** Label for a deposition: its date when known, otherwise "Deposition A". */
export function depositionLabel(side: Side, date: string): string {
  const d = shortDate(date);
  return d || `Deposition ${side}`;
}

/** Compact label without the year, for citations: "Mar 14". */
export function citationPrefix(side: Side, date: string): string {
  const d = shortDate(date);
  const noYear = d.replace(/,\s*\d{4}$/, "");
  return noYear || `Dep. ${side}`;
}

export function citationLabel(side: Side, date: string, number: number): string {
  return `${citationPrefix(side, date)}, Q${number}`;
}
