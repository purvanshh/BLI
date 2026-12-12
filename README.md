# Contradiction Review: Deposition Contradiction Detector

Compare two depositions from the same witness and get every place the story changed. Each finding is cited to the exact Q/A, classified as **direct**, **inferred**, or **dismissed** (false positive), and ranked by a confidence score our code computes and can explain term by term.

> **The model proposes; deterministic code disposes.** An LLM finds candidate pairs: OpenAI `gpt-5.4-mini` by default, or Claude, switched in `.env`. Our code checks every quote against the transcript, applies the classification rules, and computes every number.

## Run it

```bash
docker compose up --build
```

Then open http://localhost:3000. The app starts without an API key in **demo mode**: the sample transcripts run on a recorded model response, and quote verification, classification and scoring still run live. To analyze your own transcripts:

```bash
cp .env.example .env    # then set OPENAI_API_KEY (or ANTHROPIC_API_KEY)
docker compose up --build
```

An invalid key fails loudly, with a message naming the key variable. The key is read at runtime and never baked into the image or sent to the browser.

**Without Docker** (Node 20.9+; `.nvmrc` pins 24):

```bash
npm install
npm run dev        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | 148 unit, golden, regression, adversarial, security and API tests (offline, no key) |
| `npm run check` | Typecheck + lint + tests |
| `npm run eval` | Live model on the sample + 2 synthetic cases; precision/recall per type (needs a key) |
| `npm run record-demo` | Re-record the demo fixture from the live model (needs a key) |

### Model provider

The model sits behind one interface (`src/lib/llm/provider.ts`) with two adapters: OpenAI (Responses API) and Claude (Messages API). Both use a JSON-schema output, and both feed the same validation, retry, rules and scoring.

| Variable | Default | Meaning |
| --- | --- | --- |
| `LLM_PROVIDER` | whichever key is set, OpenAI first | `openai` or `anthropic` |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | none (demo mode) | the provider's key |
| `OPENAI_MODEL` / `ANTHROPIC_MODEL` | `gpt-5.4-mini` / `claude-opus-5-5` | model id |
| `OPENAI_REASONING_EFFORT` / `ANTHROPIC_EFFORT` | `low` / `medium` | `default` lets the model choose |
| `LLM_SAMPLES` | 3 for OpenAI, 1 for Claude | parallel detection passes, merged (1–5) |
| `LLM_TIMEOUT_SECONDS` | 120 | per model call |

**Why gpt-5.4-mini.** The brief's app called Claude. This build was developed and evaluated against OpenAI because that was the API key available, so it is the default. Claude is one `.env` line away (`LLM_PROVIDER=anthropic` plus `ANTHROPIC_API_KEY`). The Claude adapter is unit-tested against the same contract, but it has not been run live here.

**Why three fast passes.** One medium-effort pass of gpt-5.4-mini took 40–85 s. Three low-effort passes run in parallel and merged take 10–19 s. On the sample, the merged passes produced the same findings as the slow pass on every run (each pass misses different pairs, and the union recovers them). The rules then decide every pair as usual.

## Using it

1. **Input.** Paste or upload (.txt, drag-and-drop works) two transcripts in plain `Q:` / `A:` form. Witness and date are read from each transcript's "Deposition of … — date" caption. Pasting fills empty fields from it, and a field that disagrees with the caption is flagged with a one-click fix. The caption always wins (see below). Each panel shows a live count of parsed Q/A pairs, or tells you why it found none. Add optional **Key people and places**: findings that touch them rank high severity. **Load the sample case** fills in the original app's transcripts.
2. **Compare depositions.** A step tracker (Parsing → Finding candidates → Verifying quotes → Scoring) is driven by real server events. You can cancel at any point. A live run takes about 15–45 seconds.
3. **Review.** Three columns: Deposition A | findings | Deposition B.
   - **Click a finding**: both cited answers scroll into view in the transcript panels, with the exact quoted words highlighted.
   - **J / K** move between findings, and **Esc** clears the selection.
   - **Why 85?** opens every scoring factor with its points.
   - Filter by type and severity. Sort by severity, confidence or transcript order.
   - **Dismissed (n)** is collapsed at the bottom. It holds every ruled-out candidate with its reason, so you can audit what the tool threw away.
   - The summary line shows the counts and a **hedging drift** note: a credibility signal, not a contradiction type.
4. **Export.** **Copy the memo** (Markdown cross-examination memo with citations), **Download .md**, or **Print the memo**, which has a dedicated print stylesheet.

Inputs and the last result persist in the browser, so a refresh loses nothing. On a phone, the three columns become tabs.

## Architecture

One Next.js 16 app (App Router, TypeScript) runs as one process, with no separate backend.

```
src/
  app/api/analyze/route.ts   POST: guard → validate → stream NDJSON progress → result | error
  app/api/status/route.ts    GET: live/demo mode + model name (never the key)
  lib/
    analyze.ts               Orchestrates steps 1–7, emits progress events
    llm/                     Step 2 only: provider interface + OpenAI/Claude adapters, prompt, retry, demo fixture
    pipeline/                Steps 1, 3–7: pure, deterministic, unit-tested
      parse.ts               Q/A parser → ids A-Q1…, B-Q1…
      verify.ts              Quote verifier (token LCS, 0.9 threshold, re-citation, work budget)
      features.ts, times.ts  Hedges, absolutes, negation, clock times, scope, entities
      lexicon.ts             Every word list in one auditable file
      classify.ts            Deterministic overrides of the model's proposed type
      score.ts               Confidence factors and severity
      case-info.ts           Witness and date from each transcript's caption; form disagreements reported
      time-check.ts          Deterministic recall check: clock times given to the same question
      hedge-drift.ts         Side signal
    server/guards.ts         Body-size cap and rate/concurrency limits for the public endpoint
    domain/                  Zod schemas + types: the API contract and the model contract
    memo.ts                  Markdown memo export
  components/                UI (app shell, input, review, shared primitives)
eval/answer-keys.ts          Answer keys: golden-test oracle and eval ground truth
tests/                       Vitest suites
```

### Pipeline (`POST /api/analyze`)

1. **Parse** (deterministic).
   - Each transcript is split into Q/A pairs with stable ids. Input with zero pairs is rejected with the reason.
   - The witness and date are read from each transcript's own caption ("Deposition of Elena Marsh, February 6, 2024" or "Deposition of Marcus Webb — March 14, 2023"). Form fields only fill a gap when a transcript has none. Any disagreement ("the form said Paul Sharma, the caption says Marcus Webb") is reported on the results page and in the memo, never used silently. A memo citing the wrong session date would be worse than no memo.
2. **Detect** (model).
   - The configured provider is called with a JSON-schema output generated from the zod contract (`domain/candidates.ts`), and the result is re-validated with zod.
   - The prompt asks the model to work topic by topic and pair every related answer, compatible pairs included, so that the code, not the model, decides what is a false positive.
   - Transcripts are wrapped in `<deposition>` tags and marked as data, not instructions.
   - One retry on unusable output, then: *"The model returned an invalid response; we retried once. Try again."*
   - A deterministic **time check** then proposes any pair where the same question got a clock time in both depositions, so the time rules always see pizza vs groceries and the bedtime pair, even when the model leaves them out.
3. **Verify.** Each quote must match its cited **answer** (questions never count) at ≥ 0.9 token overlap. A real quote cited to the wrong question is re-cited and marked. Anything else is rejected before scoring. This removes the "no mention of wife" class of error.
4. **Features.** Computed from the verified quotes, never from model output: hedges, absolutes, negation, clock times (with 12-hour ambiguity and midnight handled), place scope, question similarity, key entities.
5. **Reclassify.** Deterministic overrides, each recorded and shown on the card:
   - Time pair within tolerance (10 min exact, 30 min hedged) → **dismissed**, whatever the model said, when the pair is about time or both quotes describe the same event ("at the depot from 1 until about 5" vs "got to the depot around quarter past one"). Spelled-out times ("quarter past one", "roughly five") are read. Numbers count as clock times only in a time context, so "about ten" deliveries is a count, not 10:00.
   - Same question, times beyond tolerance → **direct**.
   - **A denial met by a later admission that touches it is never "compatible"** → **inferred**. Three guards apply:
     - **A real denial:** an exclusionary word ("alone", "never", "no one", "anyone" in a denial), or a plain denial while the place scope shifts ("don't know where that is" for the warehouse vs "driven through that part of town").
     - **Touching what was denied:** "alone/no one" needs a person in the admission, "anywhere" needs a place or the denied action, "never X" needs X again. An absolute word alone never promotes a pair. "I didn't stop anywhere" vs "About 9:35" touches nothing that was denied, so it stays dismissed.
     - **Related answers:** the questions overlap, the answers share topical words, or both are about a place.

     The promoted card gets a rule-written explanation and a bridge that quotes both answers. The model's opposite reading is kept in the override note, so a card never argues with its own label. A plain denial against a same-scope admission ("no key of my own" vs "borrowed a key") is left to the model.
   - **Different questions, denial vs an admission that never names the denied thing → inferred**, with a bridge that cites both answers and the denial's question. For example, "No, I was not" (inside the hospital) vs "I signed it at the nurses' station", or "no signing authority" vs "approved it myself using my token". Generic incident words ("the impact") do not count as naming it.
   - **Same question, denial then admission → direct.** This includes the same yes/no question in different words, answered "No" then "Yes" ("Did you leave the depot?" / "Did you step away from the depot?").
   - "Direct" across different place scopes → **inferred** (the scope mismatch also costs 10 points).
   - "Direct" with an absolute against a hedged answer to a different question → **inferred**.
   - "Inferred" with no stated bridging assumption → **dismissed**.
   - A pair is dismissed as compatible only when both statements can be true with no extra assumption.
   - **One contradiction, one card.** Findings on the same topic that quote the same claim are clustered. For example, "didn't stop anywhere" and "drove straight home" both against "stopped at the gas station" become one card with "Also supported by". The lead is the pair that answers the same question. Header counts are cards, not raw pairs.
   - **Supporting evidence must stand on its own.** A pair is attached under a finding only if it conflicts by itself:
     - it answers the same question;
     - it passes a specific denial check: a person for "alone", a place for "anywhere" or "straight", a proper name the denial was about ("Have you been to Detroit?" "No, not once" vs "drove to Detroit"), or a scope shift;
     - or its other quote restates the lead's claim.

     "Never met her or spoken to her" vs "I left them on her desk" shares a quote with a real finding but conflicts with nothing. It is never shown as evidence; it is listed as "Does not conflict on its own".
   - **Nothing judged is hidden.** The Dismissed section has three groups:
     - **Not contradictions:** the audited false positives, meaning answers to the same question (or the same event) that look different but agree.
     - **Set aside:** compatible pairs across different questions, repeated answers, and pairs that do not conflict on their own.
     - **Rejected:** a quote not found in the transcript.

     Each pair of answers appears once, under its strongest reason. A pairing of answers that share nothing at all ("One sister, Dana" vs "my brother's pickup", called compatible) was never a candidate. It is counted, not listed.
   - **Every candidate is accounted for**, in a line under the Dismissed list and in the memo. For example: "19 candidates: 3 findings, 1 folded into a finding as supporting evidence, 4 dismissed, 2 set aside (listed under Dismissed), 7 duplicates merged, 2 pairings of unrelated answers ignored."
6. **Score.** Confidence and severity (below).
7. **Respond.** Findings sorted by severity then confidence, plus dismissed candidates with reasons, hedge drift, model name and latency.

### Confidence: `clamp[5,95](B + Q + A + S + T − H − P)`

| Factor | Rule | Points |
| --- | --- | --- |
| B, base | Direct 60 / Inferred 45 | 60 / 45 |
| Q, quote fidelity | Linear on the weaker quote's match ratio, 0.9 → 1.0 | 0 to +10 |
| A, absolute claim | One side says never/all/alone/nothing…, the other affirmatively says otherwise | +15 |
| S, same question | Content-word Jaccard of the two questions ≥ 0.3 | +10 |
| T, time gap | ≥ 2× tolerance +15, between 1× and 2× +7 | 0 / +7 / +15 |
| H, hedging | 5 per hedge across both quotes, capped | 0 to −20 |
| P, scope mismatch | Place scopes differ | 0 / −10 |

Bands: 75+ Strong, 50–74 Moderate, under 50 Weak. The score never reaches 100. **Severity is a separate axis:**
- **High:** touches a key entity, or concerns whereabouts on the date in question.
- **Medium:** timing, access to a location, or involving another person.
- **Low:** everything else.

"Whereabouts on the date in question" needs both:
- **an anchor:** a calendar date, a clock time, or "that afternoon / evening / night";
- **a place claim in the quotes themselves,** not just in a question.

A place claim without an anchor ("never set foot in the office" vs "every Friday") is "Concerns access to a location" (Medium).

**Key entities** are the ones typed into the form *plus* the names and places the examining lawyer asked about in both depositions (on the sample: Daniel Cho and Hargrove Street). Re-examining a name months later marks it as central to the case, so Cho ranks High even when the field is left empty.

The weights are hand-set priors. With a few hundred lawyer-labelled pairs, the path is to keep these exact features and fit a logistic regression to calibrate them.

### Sample result (demo mode reproduces the answer key exactly)

| # | Mar 14 | Sep 9 | Type | Severity | Confidence |
| --- | --- | --- | --- | --- | --- |
| 1 | Q6 "I'd never heard of him…" | Q6 "I knew of him. We had mutual friends." | Direct | High | 95 Strong |
| 2 | Q1 "I was at home all evening." | Q1 "I think I went out briefly to get some groceries" | Direct | High | 90 Strong |
| 3 | Q4 "No, never. I don't even know where that is." | Q5 "I've driven through that part of town." | Inferred (rule: scope shift) | High | 70 Moderate |
| 4 | Q3 "Around 10, maybe 10:30." | Q4 "It was late. Midnight maybe." | Direct (rule: same question, 90 min apart) | Medium | 80 Strong |
| 5 | Q2 "No, I was alone." | Q3 "My neighbor, Tom, might have seen me…" | Inferred | Medium | 60 Moderate |

Dismissed: pizza ~7pm vs groceries ~7:30 (within the 30-min hedged tolerance), "No" vs "not face to face" (compatible), and one paraphrased quote that does not exist in the transcript. The wife in Portland, the Honda Civic and "almost a year ago" appear nowhere.

**Bedtime is classified as direct, not inferred.** The brief's "sleep at 10 vs up until midnight" example is inferential because the predicates differ (slept vs was awake). Here the witness answered the *identical* question with incompatible times, so no inference is needed. The rule that makes that call is `same-question-time-conflict` in `pipeline/classify.ts`.

## Eval (live model)

`npm run eval` scores the live model plus the deterministic layer against five answer keys in `eval/answer-keys.ts`:
- the brief's sample;
- two synthetic cases with time-tolerance traps, scope and polarity changes, and must-not-appear pairs;
- two reviewer cases, Elena Marsh and Tomas Reyes, whose types and dismissals were set before the code saw them.

Where a label is genuinely arguable, the key accepts a set: stick shift, the manager's office and Delgado's contract pair may each be direct or inferred. Findings and the audited Dismissed list are scored. Set-aside rows are listed for audit but not claimed as judged false positives, so they are reported, not scored. Latest run with `gpt-5.4-mini`, effort `low`, 3 passes, 10–12 s per case:

| Type | Precision | Recall | (tp / predicted / gold) |
| --- | --- | --- | --- |
| direct | 100% | 100% | 13 / 13 / 13 |
| inferential | 100% | 100% | 6 / 6 / 6 |
| false positive | 92% | 100% | 12 / 13 / 12 |

Must-not-appear violations: 1. Okafor's reworded repeat ("Once, for a birthday party" vs "Just the one time, for his birthday") is listed as a compatible pair. The sample's "never met" vs "not face to face" false positive is proposed by a fast pass in about half the runs, so false-positive recall varies between runs.

**Five reviewer datasets** (`eval/reviewer-datasets.ts`): hospital, finance, car crash, a negative control, and entangled facts.

- **Run blind first:** transcripts in, output recorded, and only then compared with the ground truth.
- **What the blind runs got wrong:**
  - three cross-question pairs came back direct where linking them takes an assumption;
  - a genuine supporting pair ("Detroit … not once") was set aside;
  - "6:40" vs "Around 6:30" was set aside as a repeated answer.
- **After the fixes,** two further live runs got every STRICT item right on all five:
  - headers parsed;
  - direct and inferred findings correct;
  - the expected dismissals present;
  - one-deposition facts (licence, degree, glasses, daughter) absent;
  - no finding on the negative control, which shows the "No contradictions found" state;
  - the Detroit pair attached as genuine evidence;
  - nothing hidden.

**On the Tomas Reyes case**, five live runs each showed:
- depot and Helen as direct and High, with the depot card led by the same-question pair;
- the office pair kept as a finding, with the reason "Concerns access to a location";
- exactly the four expected dismissals, including "1 until about 5" vs "quarter past one … roughly five" as within tolerance;
- the two non-conflicting pairs listed as set aside rather than attached as evidence;
- nothing hidden.

**On the Elena Marsh case**, five more live runs each showed exactly the expected five findings: stop (with "drove straight home" folded in), key, headcount, phone and stick shift. They also showed exactly the three expected dismissals, and never Dana in the Dismissed list. One run also listed a paraphrased quote under "Rejected: quote not in transcript", which is the PRD's audit trail working. One pass once proposed "One sister, Dana" vs "my brother's pickup" as a contradiction. It is arguably a real one (she named only a sister when asked about siblings), so it is left to the model, but it can never fold into the stick-shift card.

**The sample checklist, run live three times with a stale "Paul Sharma / August 14" form and an empty Key people field.** Every run had:
- the right witness and date;
- the three direct findings (home vs out, Cho, bedtime);
- both inferred findings (Hargrove, alone vs Tom);
- Cho at High;
- pizza vs groceries dismissed.

The "never met" vs "not face to face" false positive appeared in about half the runs. It is a Dismissed-list item; its absence never changes a finding.

What did not help, kept here so it isn't repeated:
- **High reasoning effort:** twice as slow, and gained nothing.
- **A second "judge" call on each dismissed pair:** it agreed with the dismissal every time. It was removed.
- **Medium effort, one pass:** the same findings as three fast passes, but 40–85 s instead of 10–19 s.

## Security

The analyze endpoint is public: auth is a PRD non-goal, so anyone who can reach the URL can use it. The code enforces these limits:

- **Request size:** the body is read as a stream and capped at 200 KB even without a `Content-Length`. Each transcript is limited to 60,000 characters.
- **Quota spend:** live calls are rate-limited (6 per client per minute) with a global cap of 4 concurrent analyses. The global cap can't be bypassed by spoofing headers.
- **CPU:** the fuzzy quote matcher has a fixed work budget, and model output is capped at 80 candidates. A crafted transcript can't stall the server.
- **Prompt injection:**
  - Transcripts go to the model as tagged data.
  - Model output must match a strict schema.
  - Quotes must exist verbatim in the transcript.
  - Model text reaches the page only through React's escaping; there are no raw-HTML sinks.
- **Secrets:**
  - The key lives only on the server.
  - `.env` is excluded from git and the Docker build context.
  - `/api/status` reports only the mode and model.
  - Errors reach the user as fixed plain-language messages.
- **Container and dependencies:**
  - The container runs as a non-root user.
  - The usual security headers are set (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`).
  - `npm audit` reports 0 vulnerabilities; zod is on the patched 4.6.x line.

The rate limiter keeps its state in memory, which is correct for the single-container deployment. Running several instances would need a shared store.

## Decisions: what changed, what stayed

**Changed:**
- **Key handling.** The browser no longer calls the model API directly. The call runs in a server route, and the key lives in `.env`.
- **Output handling.** The `max_tokens: 1000` limit and regex-plus-`JSON.parse` are gone. The call now uses structured output with a 32k limit, zod validation and one retry.
- **Model.** One provider interface with OpenAI and Claude adapters, chosen in `.env` (see Model provider). Reasoning models don't accept `temperature`; the strict schema, merged passes and deterministic overrides absorb run-to-run variation.
- **Witness and date** come from the transcripts' captions, never from a stale form.
- **Transcripts.** They are no longer hardcoded: you can paste or upload, and the sample loads as a demo.
- **Citations.** Every quote is verified and cited to `Mar 14, Q6`.
- **Type, severity and confidence** are computed by our code; the model's labels are only a starting point.
- **False positives** are collapsed and auditable instead of rendered like findings.

**Kept:** the core idea of the model proposing candidates in one prompt (run as parallel passes). Splitting it into per-claim extraction plus pairwise judging is more accurate in principle, but it costs more and is slower. The pairwise judge tested above did not pay for itself with `gpt-5.4-mini` on two short transcripts. The scaling path for 200-page depositions is to chunk by topic and pair within each topic.

**Deliberately not done** (PRD non-goals): PDF or page:line court-reporter formats, more than two transcripts, auth or multi-user, and a fourth "story evolution" type. Hedging drift is shown as a side signal only.

## Testing

`npm test` runs 140 tests, all offline:

- **Unit**
  - Parser: formats, continuation lines, unanswered questions, CRLF, curly quotes.
  - Quote verifier: exact, punctuation-insensitive, ellipsis, wrong citation, question text rejected.
  - Time extraction and gap arithmetic, including the 12-hour ambiguity and midnight.
  - Hedges, absolutes, scope, entity matching.
  - Every scoring factor and its boundaries: clamping, bands, and the PRD's worked example (= 85).
  - Every override rule, the memo export, and the labels.
- **Golden.** The demo fixture through steps 3–7 reproduces the answer key's types, severities and bands. Every confidence equals the sum of its factors, and the wife, Civic and "almost a year" never appear.
- **Review regression** (`tests/regression-review.test.ts`). It replays the exact live run a reviewer flagged: gpt-5.4-mini's four candidates, a stale "Paul Sharma / August 14" form, and an empty Key people field. It asserts:
  - the witness and date come from the transcript, in the UI data and the memo;
  - the Hargrove pair is inferred with a bridge and −10 for scope;
  - Cho ranks High from detected entities;
  - pizza vs groceries is dismissed by the time check;
  - the hedging note is neutral.

  On the full sample it asserts at least two inferred findings (Hargrove and alone/Tom), at least two dismissed pairs (pizza and met-Cho), and the right severities. It also checks that the denial rule does not over-reach (borrowed key, "the whole meeting", unrelated pairs).
- **Second golden test** (`tests/regression-marsh.test.ts`). It replays a reviewer's live run on the Elena Marsh case, including the bogus "didn't stop anywhere" vs "About 9:35" pair, a duplicate, a contradicted dismissal and enumeration noise. It asserts:
  - the comma-caption witness and dates;
  - five separate findings, with stick shift allowed as direct or inferred;
  - "drove straight home" folded into the stop finding;
  - the bogus pair gone;
  - exactly three dismissals;
  - no Dana in the Dismissed list;
  - every candidate accounted for;
  - a promoted card never keeping the model's "does not conflict" explanation.
- **Fourth golden test** (`tests/regression-datasets.test.ts`). It replays the blind-run failures on the five reviewer datasets and asserts:
  - the cross-question denials are inferred, and the same-question ones stay direct and High;
  - the Detroit pair is attached as supporting evidence;
  - 6:40 vs 6:30 is a time-tolerance dismissal;
  - the negative control produces no finding.
- **Third golden test** (`tests/regression-reyes.test.ts`). It replays a reviewer's live run on the Tomas Reyes case, which had two non-conflicting pairs attached as evidence, a false "whereabouts" reason and a hidden dismissal. It asserts:
  - depot and Helen are direct and High; the office pair is a finding, with lower confidence, and the reason "Concerns access to a location";
  - neither bad pair is attached as evidence, and both are listed as set aside;
  - exactly four audited dismissals, with time-tolerance reasons;
  - the footer has no "not listed" count, and every candidate is accounted for;
  - the sons never appear, and "about ten" deliveries is not read as a clock time.
- **Adversarial**
  - Hallucinated quotes, quotes taken from questions, same-deposition pairs, swapped sides and duplicates.
  - "around 8" vs "8:05" must be dismissed; 8:00 vs 8:20 exact must be direct.
  - Malformed output, then a retry that succeeds.
  - Schema-invalid then truncated output → the clean error message.
  - A refusal is not retried. Invalid key, rate limit and connection failures each map to plain language.
- **Security**
  - An oversized chunked body with no `Content-Length` is rejected.
  - Per-client and global rate limits, including spoofed client keys.
  - The verifier stays under 1s on a 10,000-word answer against a 2,000-word quote.
  - Model output beyond the candidate cap is ignored.
- **API**
  - The NDJSON stream contract, plus rejection of malformed and oversized bodies.
  - Status never leaks the key.
  - A regression test that the live model call is not aborted when the route returns its stream.

**End to end:** the Docker image was built from a clean export of the repository and driven in a real browser.

- **Demo mode:**
  - Load the sample case → compare → click-to-highlight → Why popover → J/K → dismissed section.
  - Persistence across a refresh, and .txt upload with caption autofill.
  - Rejection of a non-text file, the confirm dialogs, and the demo-mode guard.
  - Mobile at 390px with no horizontal scroll, and the print memo.
- **Live mode with an OpenAI key:** the sample and a synthetic case, with no browser console errors. Also the reviewer's scenario: stale witness and date typed into the form, then the transcripts pasted in. The fields auto-fill from the captions, the mismatch is flagged in the form, and the results and memo show Marcus Webb, Sep 9 with a "Check:" note.
- **Invalid key:** the specific error banner appears.

## Limitations

- Plain-text `Q:` / `A:` only. Next step: page:line parsing for court-reporter PDFs.
- The demo fixture was written to match the schema and a typical model output on the sample, including three classic model mistakes, so demo mode exercises every override rule. `npm run record-demo` replaces it with a live recording. The golden test pins the fixture, so re-recording may require updating it.
- The scoring weights are priors, not fitted (see the calibration path above). The lexicons are English, live in one file, and are easy to tune.
- The severity rule uses the model's `topic` label as one input, alongside deterministic cues for key entities, whereabouts and times.
- gpt-5.4-mini is nondeterministic: the "never met" vs "not face to face" false positive shows up in about half the runs, and synthetic cases vary by a finding or so between runs.
- The Claude adapter matches the same tested contract but has not been run live here (no key was available).
- Not deployed. To deploy on Vercel, run `vercel deploy` and set the provider key in the project's environment. Without a key it serves demo mode.
