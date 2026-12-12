/**
 * Word lists behind every deterministic feature. Kept in one file so a
 * reviewer can audit (and a firm can tune) them without reading code.
 * All entries are matched as whole phrases on normalised text.
 */

/** Hedges weaken a statement. PRD lexicon plus common deposition hedges. */
export const HEDGES = [
  "maybe",
  "around",
  "i think",
  "might",
  "probably",
  "about",
  "sort of",
  "kind of",
  "i don't remember",
  "i don't recall",
  "i can't recall",
  "i guess",
  "i believe",
  "or something",
  "roughly",
  "approximately",
  "not sure",
  "i'm not sure",
  "perhaps",
  "possibly",
  "i suppose",
] as const;

/**
 * Absolutes make a claim falsifiable by a single counter-example, which is
 * what makes a later change undeniable.
 */
export const ABSOLUTES = [
  "never",
  "all evening",
  "all night",
  "all day",
  "the whole",
  "the entire",
  "alone",
  "no one",
  "nobody",
  // In a denial these are as blanket as "no one" ("I didn't see anyone").
  "anyone",
  "anybody",
  "anywhere",
  "nowhere",
  // "drove straight home": no stops on the way.
  "straight",
  "nothing",
  "always",
  "none",
  "not once",
  "at all",
  "every",
  "all",
] as const;

/** Negation markers used to decide polarity of a quote. */
export const NEGATIONS = ["no", "not", "never", "n't", "nobody", "nothing", "none", "neither", "nor"] as const;

/**
 * Scope tiers for places. A denial at one tier and an admission at
 * another ("never been to the warehouse" vs "driven through that part of
 * town") is a scope shift: the witness has a real escape route, so the
 * pair needs a bridging inference rather than being a direct conflict.
 */
export const SCOPE_TIERS: Record<string, readonly string[]> = {
  premises: [
    "warehouse",
    "building",
    "house",
    "apartment",
    "store",
    "shop",
    "office",
    "inside",
    "room",
    "restaurant",
    "bar",
    "garage",
    "property",
    "premises",
  ],
  area: [
    "area",
    "part of town",
    "neighborhood",
    "neighbourhood",
    "vicinity",
    "district",
    "general area",
    "side of town",
    "region",
    "nearby",
    "near",
  ],
};
