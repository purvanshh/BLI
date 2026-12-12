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
| `npm test` | 116 unit, golden, regression, adversarial, security and API tests (offline, no key) |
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
   - The witness and date are read from each transcript's own caption. Form fields only fill a gap when a transcript has none. Any disagreement ("the form said Paul Sharma, the caption says Marcus Webb") is reported on the results page and in the memo, never used silently. A memo citing the wrong session date would be worse than no memo.
2. **Detect** (model).
   - The configured provider is called with a JSON-schema output generated from the zod contract (`domain/candidates.ts`), and the result is re-validated with zod.
   - The prompt asks the model to work topic by topic and pair every related answer, compatible pairs included, so that the code, not the model, decides what is a false positive.
   - Transcripts are wrapped in `<deposition>` tags and marked as data, not instructions.
   - One retry on unusable output, then: *"The model returned an invalid response; we retried once. Try again."*
   - A deterministic **time check** then proposes any pair where the same question got a clock time in both depositions, so the time rules always see pizza vs groceries and the bedtime pair, even when the model leaves them out.
3. **Verify.** Each quote must match its cited **answer** (questions never count) at ≥ 0.9 token overlap. A real quote cited to the wrong question is re-cited and marked. Anything else is rejected before scoring. This removes the "no mention of wife" class of error.
4. **Features.** Computed from the verified quotes, never from model output: hedges, absolutes, negation, clock times (with 12-hour ambiguity and midnight handled), place scope, question similarity, key entities.
5. **Reclassify.** Deterministic overrides, each recorded and shown on the card:
   - Time pair within tolerance (10 min exact, 30 min hedged) → **dismissed**, whatever the model said.
   - Same question, times beyond tolerance → **direct**.
   - **A denial met by a later admission is never "compatible"** → **inferred**, with the bridge written out. The denial must be exclusionary ("alone", "never", "no one", "anyone" in a denial), or a plain denial while the place scope shifts ("don't know where that is" for the warehouse vs "driven through that part of town"). The two answers must be related: their questions overlap, they share topical words, or both are about a place. A plain denial against a same-scope admission ("no key of my own" vs "borrowed a key") is left to the model.
   - "Direct" across different place scopes → **inferred** (the scope mismatch also costs 10 points).
   - "Direct" with an absolute against a hedged answer to a different question → **inferred**.
   - "Inferred" with no stated bridging assumption → **dismissed**.
   - A pair is dismissed as compatible only when both statements can be true with no extra assumption. Compatible pairs that are unrelated, or the same answer repeated, are set aside and counted rather than listed, so the real false positives stay readable.
   - The same conflict quoted twice (overlapping quotes from the same two answers) is merged into one finding.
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

Bands: 75+ Strong, 50–74 Moderate, under 50 Weak. The score never reaches 100. **Severity is a separate axis.** High: touches a key entity, or concerns whereabouts on the date in question. Medium: timing, or contact with third parties. Low: everything else.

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

`npm run eval` scores the live model plus the deterministic layer against three answer keys in `eval/answer-keys.ts`: the sample and two synthetic cases with time-tolerance traps, scope and polarity changes, and must-not-appear pairs. Latest run with `gpt-5.4-mini`, effort `low`, 3 passes:

| Type | Precision | Recall | (tp / predicted / gold) |
| --- | --- | --- | --- |
| direct | 80% | 100% | 8 / 10 / 8 |
| inferential | 67% | 67% | 2 / 3 / 3 |
| false positive | 67% | 80% | 4 / 6 / 5 |

On the assignment's sample, that run found every answer-key item in 18.7 s. Its only extras were two defensible ones: "home all evening" vs "Tom saw me in the parking lot" as inferred, and the pizza re-question as compatible. The remaining misses are judgement calls in my own synthetic keys:
- Delgado's "never spoke about any contract" vs "he mentioned it once" came back **direct** where my key says inferred.
- "No key of my own" vs "borrowed a key" came back **direct** where my key says compatible.

One must-not-appear violation remains: Okafor's reworded repeat ("Once, for a birthday party" vs "Just the one time, for his birthday") is listed as a compatible pair.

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

`npm test` runs 116 tests, all offline:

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
