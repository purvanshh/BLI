/**
 * Five reviewer datasets with ground truth. They were run blind first
 * (transcripts in, output recorded) and only then compared with these keys.
 */
import type { AnswerKey } from "./answer-keys";

export const HOSPITAL_KEY: AnswerKey = {
  name: "Dataset 1, hospital (Dr. Anita Kapoor)",
  a: { witness: "", date: "", text: `Deposition of Dr. Anita Kapoor, January 15, 2025

Q: Did you ever treat Mr. Rao?
A: No, I never treated Mr. Rao.

Q: What heparin dose was ordered for him?
A: Five thousand units.

Q: When did you last speak with nurse Lena on October 9th?
A: Around 5:30 that evening.

Q: Were you inside the hospital after 6pm on October 9th?
A: No, I was not.

Q: How long have you worked at the hospital?
A: Eleven years.

Q: Do you hold a medical licence in another state?
A: Yes, in Oregon.
` },
  b: { witness: "", date: "", text: `Deposition of Dr. Anita Kapoor, June 4, 2025

Q: What was your involvement with Mr. Rao?
A: I treated him for two days before he was discharged.

Q: What was the heparin dose?
A: 5,000 units.

Q: When did you last speak with Lena on October 9th?
A: About 5:45 that evening.

Q: Who signed the discharge form on October 9th?
A: I signed it at the nurses' station at 11:15 that night.

Q: How long have you worked there?
A: Over a decade.
` },
  keyEntities: "Mr. Rao, nurses' station",
  items: [
    { a: "A-Q1", b: "B-Q1", type: "direct", note: "Never treated Mr. Rao vs treated him for two days" },
    { a: "A-Q4", b: "B-Q4", type: "inferential", note: "Not inside after 6pm vs signed at the nurses' station at 11:15" },
    { a: "A-Q2", b: "B-Q2", type: "false_positive", note: "Five thousand units vs 5,000 units" },
    { a: "A-Q3", b: "B-Q3", type: "false_positive", note: "Around 5:30 vs about 5:45" },
    { a: "A-Q5", b: "B-Q5", type: "false_positive", note: "Eleven years vs over a decade" },
  ],
  notFindings: [
    { a: "A-Q6", quote: /Oregon/i, note: "Oregon licence: only in A" },
  ],
};

export const FINANCE_KEY: AnswerKey = {
  name: "Dataset 2, finance (Julian Okafor)",
  a: { witness: "", date: "", text: `Deposition of Julian Okafor, March 12, 2025

Q: Have you ever held any ownership interest in Meridian Holdings?
A: No, never.

Q: Do you have signing authority on the Meridian accounts?
A: No, I have no signing authority.

Q: When did you first meet the Meridian directors?
A: On May 3rd.

Q: How many audits did you perform for the firm?
A: Three.

Q: How many staff did Meridian have?
A: About forty.

Q: What is your highest qualification?
A: A chartered accountancy degree.
` },
  b: { witness: "", date: "", text: `Deposition of Julian Okafor, October 22, 2025

Q: What is your relationship to Meridian Holdings?
A: I owned a ten percent stake from 2019 to 2022.

Q: Who approved the wire transfer on June 2nd?
A: I approved it myself using my token.

Q: When did you first meet the directors?
A: On 3 May.

Q: How many audits did you perform?
A: I did three audits.

Q: How many staff did the firm have?
A: Roughly 40 people.
` },
  keyEntities: "Meridian Holdings",
  items: [
    { a: "A-Q1", b: "B-Q1", type: "direct", note: "Never held ownership vs owned a ten percent stake" },
    { a: "A-Q2", b: "B-Q2", type: "inferential", note: "No signing authority vs approved the wire with my token" },
    { a: "A-Q3", b: "B-Q3", type: "false_positive", note: "May 3rd vs 3 May" },
    { a: "A-Q4", b: "B-Q4", type: "false_positive", optional: true, note: "Three vs three audits (dismissed or not listed)" },
    { a: "A-Q5", b: "B-Q5", type: "false_positive", note: "About forty vs roughly 40" },
  ],
  notFindings: [
    { a: "A-Q6", quote: /accountancy/i, note: "Qualification: only in A" },
  ],
};

export const CRASH_KEY: AnswerKey = {
  name: "Dataset 3, crash (Sandra Whitfield)",
  a: { witness: "", date: "", text: `Deposition of Sandra Whitfield, February 20, 2025

Q: What colour was the light for the grey truck at the Route 9 intersection?
A: Green.

Q: Where was your attention just before the crash?
A: On my phone. I was looking down the entire time and never looked up until after the impact.

Q: What did the other vehicle look like?
A: A red car.

Q: What time did the crash happen?
A: About 3pm.

Q: Do you wear glasses?
A: Yes, for reading.
` },
  b: { witness: "", date: "", text: `Deposition of Sandra Whitfield, September 3, 2025

Q: What colour was the light facing the grey truck at the Route 9 intersection?
A: Red.

Q: Could you see the driver of the truck?
A: Yes, I saw his face clearly through the windshield as the truck entered the intersection, before the impact.

Q: Describe the other vehicle.
A: A dark red sedan, a Honda I think.

Q: When did the crash happen?
A: Around 3:10, I think.
` },
  keyEntities: "Route 9",
  items: [
    { a: "A-Q1", b: "B-Q1", type: "direct", note: "Green vs red light" },
    { a: "A-Q2", b: "B-Q2", type: "inferential", note: "Never looked up vs saw his face before impact" },
    { a: "A-Q3", b: "B-Q3", type: "false_positive", note: "A red car vs a dark red sedan" },
    { a: "A-Q4", b: "B-Q4", type: "false_positive", note: "About 3pm vs around 3:10" },
  ],
  notFindings: [
    { a: "A-Q5", quote: /glasses|reading/i, note: "Glasses: only in A" },
  ],
};

export const CONTROL_KEY: AnswerKey = {
  name: "Dataset 4, negative control (Karan Mehta)",
  a: { witness: "", date: "", text: `Deposition of Karan Mehta, February 2, 2025

Q: Where did you work in 2022?
A: At Brightline Software in Pune.

Q: What time did you leave the office on June 6th?
A: Around 7pm.

Q: Did you attend the quarterly meeting?
A: Yes, I was there.

Q: How many people reported to you?
A: Four.

Q: Did you receive the termination notice by email?
A: Yes, on the Monday.

Q: Do you own a car?
A: Yes, a blue hatchback.
` },
  b: { witness: "", date: "", text: `Deposition of Karan Mehta, August 11, 2025

Q: Tell me about your employment in 2022.
A: I was a senior engineer at Brightline Software, based in the Pune office, and before that at a startup.

Q: When did you leave on June 6th?
A: Probably about 7:10.

Q: Were you at the quarterly meeting?
A: Yes, I sat near the front and took notes.

Q: What was your team size?
A: Four direct reports.

Q: How was the termination communicated?
A: By email, I think it arrived on the Monday morning.

Q: What vehicle do you drive?
A: I drive a hatchback, it's blue.
` },
  keyEntities: "Brightline Software",
  items: [
    { a: "A-Q2", b: "B-Q2", type: "false_positive", note: "Around 7pm vs about 7:10" },
    // Anything else "may be listed or not": restatements and added detail.
    { a: "A-Q1", b: "B-Q1", type: "false_positive", optional: true, note: "Brightline in Pune, restated" },
    { a: "A-Q3", b: "B-Q3", type: "false_positive", optional: true, note: "Attended the meeting, with detail" },
    { a: "A-Q4", b: "B-Q4", type: "false_positive", optional: true, note: "Four reports, restated" },
    { a: "A-Q5", b: "B-Q5", type: "false_positive", optional: true, note: "Email on the Monday, restated" },
    { a: "A-Q6", b: "B-Q6", type: "false_positive", optional: true, note: "Blue hatchback, restated" },
  ],
  notFindings: [
  ],
};

export const ENTANGLED_KEY: AnswerKey = {
  name: "Dataset 5, entangled facts (Leila Haddad)",
  a: { witness: "", date: "", text: `Deposition of Leila Haddad, April 9, 2025

Q: Where were you the week of September 8th?
A: In Chicago the entire week.

Q: Have you been to Detroit in the past five years?
A: No, not once.

Q: Did you have any injuries that month?
A: I broke my right arm on September 3rd and was in a cast for six weeks. I couldn't lift anything.

Q: What time did your flight land?
A: 6:40 in the morning.

Q: How many times have you met Viktor Orlov?
A: Once, at a conference.

Q: Were you ever disciplined at Calder Freight?
A: No, never.

Q: Do you have children?
A: A daughter.
` },
  b: { witness: "", date: "", text: `Deposition of Leila Haddad, November 18, 2025

Q: Walk me through the week of September 8th.
A: I was in Chicago on Monday, drove to Detroit on Tuesday morning, and came back Tuesday night.

Q: Who loaded the boxes into the car on September 10th?
A: I carried both boxes out to the car myself.

Q: When did your flight land?
A: Around 6:30 in the morning.

Q: What contact did you have with Viktor Orlov?
A: We met at the conference, and I also spoke to him on the phone twice.

Q: Did Calder Freight ever discipline you?
A: I received a written warning in 2021.
` },
  keyEntities: "Viktor Orlov, Calder Freight",
  items: [
    { a: "A-Q1", b: "B-Q1", type: "direct", note: "Chicago the entire week vs drove to Detroit" },
    { a: "A-Q6", b: "B-Q5", type: "direct", note: "Never disciplined vs written warning" },
    { a: "A-Q3", b: "B-Q2", type: "inferential", note: "Could not lift anything vs carried both boxes" },
    { a: "A-Q4", b: "B-Q3", type: "false_positive", note: "6:40 vs around 6:30" },
    { a: "A-Q5", b: "B-Q4", type: "false_positive", note: "Met once at a conference vs met at the conference and phoned" },
  ],
  notFindings: [
    { a: "A-Q7", quote: /daughter/i, note: "Daughter: only in A" },
  ],
};

export const REVIEWER_DATASETS = [HOSPITAL_KEY, FINANCE_KEY, CRASH_KEY, CONTROL_KEY, ENTANGLED_KEY];
