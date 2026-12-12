/**
 * Answer keys: the test oracle for the golden test and for `npm run eval`.
 * Written before the code. Each expected item names the Q/A pair on each
 * side, its type, and (for shown findings) severity and confidence band.
 * `notFindings` lists pairs that must not appear even as dismissed
 * false positives, because one side has no conflicting statement.
 */
import { SAMPLE } from "@/lib/sample";
import type { ConfidenceBand, ContradictionType, Severity } from "@/lib/domain/types";

export interface KeyItem {
  a: string;
  b: string;
  type: ContradictionType;
  /** Where the label is arguable, the other types that also count as right. */
  alsoAccept?: ContradictionType[];
  /** Either outcome is acceptable: neither a miss if absent nor an extra if present. */
  optional?: boolean;
  severity?: Severity;
  bands?: ConfidenceBand[];
  note: string;
}

export interface AnswerKey {
  name: string;
  a: { witness: string; date: string; text: string };
  b: { witness: string; date: string; text: string };
  keyEntities: string;
  items: KeyItem[];
  /** Pairs that must never surface. `quote` narrows it to a specific claim inside that answer. */
  notFindings: { a: string; b?: string; quote?: RegExp; note: string }[];
}

export const SAMPLE_KEY: AnswerKey = {
  name: "Sample (Marcus Webb)",
  a: { ...SAMPLE.a },
  b: { ...SAMPLE.b },
  keyEntities: SAMPLE.keyEntities,
  items: [
    { a: "A-Q1", b: "B-Q1", type: "direct", severity: "high", bands: ["strong"], note: "At home all evening vs went out for groceries (alibi)" },
    { a: "A-Q6", b: "B-Q6", type: "direct", severity: "high", bands: ["strong"], note: "Never heard of Cho vs knew of him" },
    { a: "A-Q3", b: "B-Q4", type: "direct", severity: "medium", bands: ["strong", "moderate"], note: "Bedtime 10-10:30 vs midnight, same question" },
    { a: "A-Q4", b: "B-Q5", type: "inferential", severity: "high", bands: ["moderate", "strong"], note: "Warehouse vs part of town (scope shift)" },
    { a: "A-Q2", b: "B-Q3", type: "inferential", severity: "medium", bands: ["moderate", "weak"], note: "Alone vs neighbor might have seen him" },
    { a: "A-Q1", b: "B-Q1", type: "false_positive", note: "Pizza ~7pm vs groceries ~7:30: compatible" },
    { a: "A-Q6", b: "B-Q6", type: "false_positive", note: "Had not met Cho vs not face to face: consistent" },
  ],
  notFindings: [
    { a: "A-Q2", quote: /wife|portland|sister/i, note: "Wife in Portland: only one side" },
    { a: "A-Q5", note: "Honda Civic: never revisited" },
    { a: "A-Q1", b: "B-Q2", quote: /almost a year/i, note: "\"Almost a year ago\" is hedging, not a contradiction" },
  ],
};

/* Two synthetic pairs written for the eval. */

const DELGADO_A = `Deposition of Rosa Delgado — February 2, 2024

Q: What time did you leave the office on June 12th?
A: Exactly 6:00. I always leave at six.

Q: Where did you go after work?
A: Straight home. I didn't stop anywhere.

Q: Did you take your car that day?
A: Yes, I drove my own car to work.

Q: Have you ever discussed the Lambert contract with Mr. Hale?
A: Never. I've never spoken to him about any contract.

Q: Were you at the June 10th planning meeting?
A: Yes, I attended the whole meeting.

Q: Do you have a key to the records room?
A: No. Only the managers have keys.
`;

const DELGADO_B = `Deposition of Rosa Delgado — August 20, 2024

Q: When did you leave work on June 12th?
A: Around 6:05, I think.

Q: After leaving work, did you go anywhere?
A: I stopped at the pharmacy on Elm Street to pick up a prescription, then went home.

Q: How did you get to work that day?
A: I took the bus. My car was in the shop that week.

Q: Did Mr. Hale ever raise the Lambert contract with you?
A: He mentioned it once at lunch, but I didn't really discuss it with him.

Q: Tell me about the June 10th planning meeting.
A: I came in about halfway through. I was stuck on a call before that.

Q: How did you get into the records room on June 12th?
A: I borrowed Linda's key. She's a manager.
`;

export const DELGADO_KEY: AnswerKey = {
  name: "Synthetic 1 (Rosa Delgado)",
  a: { witness: "Rosa Delgado", date: "February 2, 2024", text: DELGADO_A },
  b: { witness: "Rosa Delgado", date: "August 20, 2024", text: DELGADO_B },
  keyEntities: "Lambert contract, records room",
  items: [
    { a: "A-Q1", b: "B-Q1", type: "false_positive", note: "Exactly 6:00 vs around 6:05: within tolerance" },
    { a: "A-Q2", b: "B-Q2", type: "direct", note: "Straight home, no stops vs stopped at the pharmacy" },
    { a: "A-Q3", b: "B-Q3", type: "direct", note: "Drove own car vs took the bus, car in shop" },
    { a: "A-Q4", b: "B-Q4", type: "inferential", alsoAccept: ["direct"], note: "Never spoken about any contract vs he mentioned it at lunch (direct is defensible)" },
    { a: "A-Q5", b: "B-Q5", type: "direct", note: "Attended the whole meeting vs came in halfway" },
    { a: "A-Q6", b: "B-Q6", type: "false_positive", note: "No key of her own vs borrowed a manager's key: compatible" },
  ],
  notFindings: [],
};

const OKAFOR_A = `Deposition of James Okafor — January 9, 2025

Q: Where were you at 9pm on October 4th?
A: At the Riverside Diner with my brother.

Q: How long were you there?
A: About two hours. We left around 11.

Q: Did you see the defendant that night?
A: I didn't see anyone I knew besides my brother.

Q: Did you drink alcohol that evening?
A: I had one beer with dinner.

Q: Have you been to the defendant's apartment?
A: Once, for a birthday party last year.
`;

const OKAFOR_B = `Deposition of James Okafor — July 15, 2025

Q: Where were you at 9pm on October 4th?
A: I was at the Riverside Diner with my brother, Paul.

Q: When did you leave the diner?
A: We left a little before 11, maybe 10:50.

Q: Did anyone else join you at the diner?
A: Marcus, the defendant, stopped by our table for a few minutes to say hello.

Q: What did you drink that night?
A: A couple of beers, maybe three over the evening.

Q: How many times have you been to the defendant's apartment?
A: Just the one time, for his birthday.
`;

export const OKAFOR_KEY: AnswerKey = {
  name: "Synthetic 2 (James Okafor)",
  a: { witness: "James Okafor", date: "January 9, 2025", text: OKAFOR_A },
  b: { witness: "James Okafor", date: "July 15, 2025", text: OKAFOR_B },
  keyEntities: "Riverside Diner",
  items: [
    { a: "A-Q2", b: "B-Q2", type: "false_positive", note: "Left around 11 vs maybe 10:50: within tolerance" },
    { a: "A-Q3", b: "B-Q3", type: "direct", alsoAccept: ["inferential"], note: "Saw no one he knew vs defendant stopped by the table (inferred is defensible: it assumes he knew the defendant)" },
    { a: "A-Q4", b: "B-Q4", type: "direct", note: "One beer vs a couple, maybe three" },
  ],
  notFindings: [
    { a: "A-Q1", b: "B-Q1", note: "Same answer both times" },
    { a: "A-Q5", b: "B-Q5", note: "Same answer both times" },
  ],
};

/* A reviewer's case: types and dismissals certain, severities rule-dependent. */

const MARSH_A = `Deposition of Elena Marsh, February 6, 2024

Q: Where were you at 9pm on June 12th?
A: I was at the office until about 9, then I drove straight home.

Q: Did you stop anywhere on the way home?
A: No, I didn't stop anywhere.

Q: When did you get home?
A: Around 9:30.

Q: Do you know Raymond Pike?
A: Yes, he was my supervisor for two years.

Q: Have you ever had a key to the Delta Street unit?
A: No, I have never had a key to the Delta Street unit.

Q: How many people were at the office that evening?
A: Three of us were there.

Q: Was your phone on that night?
A: No, I switch it off at 9 every night, no exceptions.

Q: Can you drive a manual transmission?
A: No, I've never learned to drive stick.

Q: Do you have any siblings?
A: One sister, Dana.
`;

const MARSH_B = `Deposition of Elena Marsh, August 20, 2024

Q: Walk me through the evening of June 12th.
A: I left the office a bit after 9 and went home.

Q: Did you stop anywhere on the way?
A: Yes, at the gas station on Delta Street, for about ten minutes.

Q: When did you get home?
A: About 9:35.

Q: What was your relationship with Raymond Pike?
A: He supervised me for a couple of years.

Q: Have you ever held a key to the Delta Street unit?
A: I held a spare key to the Delta Street unit for a few months in 2021, then gave it back.

Q: Who was at the office that evening?
A: It was just two of us.

Q: Did you speak to anyone after you left the office?
A: I texted my supervisor around 9:50 to say the report was finished.

Q: Did you borrow any vehicles that summer?
A: I drove my brother's pickup a few times, the old stick shift one.
`;

export const MARSH_KEY: AnswerKey = {
  name: "Reviewer case (Elena Marsh)",
  a: { witness: "", date: "", text: MARSH_A },
  b: { witness: "", date: "", text: MARSH_B },
  keyEntities: "Raymond Pike, Delta Street",
  items: [
    { a: "A-Q2", b: "B-Q2", type: "direct", note: "Didn't stop anywhere vs stopped at the gas station" },
    { a: "A-Q5", b: "B-Q5", type: "direct", note: "Never had a key vs held a spare key" },
    { a: "A-Q6", b: "B-Q6", type: "direct", note: "Three of us vs two of us" },
    { a: "A-Q7", b: "B-Q7", type: "inferential", note: "Phone off at 9 vs texted at 9:50" },
    { a: "A-Q8", b: "B-Q8", type: "inferential", alsoAccept: ["direct"], note: "Never learned stick vs drove a stick shift (direct is defensible)" },
    { a: "A-Q3", b: "B-Q3", type: "false_positive", note: "9:30 vs 9:35, inside tolerance" },
    { a: "A-Q1", b: "B-Q1", type: "false_positive", note: "Until about 9 vs a bit after 9" },
    { a: "A-Q4", b: "B-Q4", type: "false_positive", note: "Two years vs a couple of years" },
  ],
  notFindings: [{ a: "A-Q9", note: "The sister Dana: only in Deposition A" }],
};

const REYES_A = `Deposition of Tomas Reyes, April 3, 2024

Q: Where were you on the afternoon of March 8th?
A: I was at the depot from 1 until about 5, working the loading dock.

Q: Did you leave the depot at any point?
A: No, I never left the depot that afternoon.

Q: How much cash was in the register drawer when you counted it?
A: Exactly $400.

Q: Do you know Helen Brandt?
A: No, I've never met her or spoken to her.

Q: Have you ever been inside the manager's office?
A: No, never. I've never set foot in there.

Q: How many deliveries did you handle that day?
A: About ten.

Q: What time did the white van leave?
A: Around 4:30.

Q: Do you have children?
A: Two sons.
`;

const REYES_B = `Deposition of Tomas Reyes, September 17, 2024

Q: Describe your afternoon of March 8th.
A: I got to the depot around quarter past one and worked the dock until roughly five.

Q: Did you step away from the depot?
A: Yes, I walked to the corner store for water, maybe fifteen minutes.

Q: How much cash was in the drawer?
A: I counted four hundred dollars.

Q: What is your connection to Helen Brandt?
A: She is the regional manager. I spoke to her at the holiday party and on the phone twice.

Q: How did the weekly delivery slips get to the manager?
A: I left them on her desk every Friday.

Q: How many deliveries did you handle?
A: Nine or ten, I didn't keep count.

Q: When did the white van leave?
A: Just before 4:45, I think.
`;

export const REYES_KEY: AnswerKey = {
  name: "Reviewer case 2 (Tomas Reyes)",
  a: { witness: "", date: "", text: REYES_A },
  b: { witness: "", date: "", text: REYES_B },
  keyEntities: "Helen Brandt, Ashford Logistics",
  items: [
    { a: "A-Q2", b: "B-Q2", type: "direct", note: "Never left the depot vs walked to the corner store" },
    { a: "A-Q4", b: "B-Q4", type: "direct", note: "Never met or spoke to Helen vs spoke to her" },
    { a: "A-Q5", b: "B-Q5", type: "inferential", alsoAccept: ["direct"], note: "Never set foot in the office vs left slips on her desk" },
    { a: "A-Q1", b: "B-Q1", type: "false_positive", note: "1 to 5 vs quarter past one to roughly five" },
    { a: "A-Q3", b: "B-Q3", type: "false_positive", note: "$400 vs four hundred dollars" },
    { a: "A-Q6", b: "B-Q6", type: "false_positive", note: "About ten vs nine or ten" },
    { a: "A-Q7", b: "B-Q7", type: "false_positive", note: "Around 4:30 vs just before 4:45" },
  ],
  notFindings: [{ a: "A-Q8", note: "The sons: only in Deposition A" }],
};

export const ALL_KEYS = [SAMPLE_KEY, DELGADO_KEY, OKAFOR_KEY, MARSH_KEY, REYES_KEY];
