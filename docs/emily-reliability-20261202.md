# Emily call reliability candidate — not deployed

This branch prepares changes against source commit 92b266b. It is not a snapshot
of the deployed Worker or the current Retell prompt. Do not deploy the entire
source branch over production: the production database and phone configuration
contain changes not represented by that baseline. Compare the narrow diff to
the actual deployed source first and preserve those changes.

## Implemented in this candidate

- Only the Retell lifecycle webhook accepts up to 1 MiB. Tools, including
  createBooking, retain their 64 KiB streamed body bound. Full-body signature,
  timestamp, call identity, settings and event deduplication checks remain.
- Pending automatic abandoned-call follow-ups remain available under Abandoned
  calls but are excluded from the Callbacks view and pending callback count.
  No historical rows are deleted or resolved.
- lookupCustomer's tool description explicitly states that it returns no job,
  appointment date, arrival window or booking status.
- An offline prompt preparation function preserves the entire current published
  prompt and prepends targeted completion rules. It rejects an obsolete baseline
  missing the approved fee, calendar-first or owner-routing blocks. Applying the
  function again replaces its own block rather than duplicating instructions.
  It never updates an agent or publishes a version.

Prepare the prompt from a freshly exported current published phone prompt:

```sh
node scripts/prepare-emily-reliability.mjs CURRENT_PUBLISHED_PROMPT.txt CANDIDATE_PROMPT.txt
```

Do not substitute retellProductionPrompt: that source has an older greeting and
other differences from published V46. Retain V46 voice, exact greeting, recording
policy, owner routing, tool URLs and Remove noise + background speech setting.

## Validation completed

- 158 tests passed using:
  `node --test --test-skip-pattern='real PostgreSQL|VIP PostgreSQL' scripts/receptionist.test.mjs scripts/receptionist-vip.test.mjs scripts/receptionist-isolation.test.mjs scripts/phone-blocks.test.mjs`
- New lifecycle integration test ran actual SQL in the in-memory PGlite
  PostgreSQL engine, with synthetic signed payloads exceeding 64 KiB and repeated
  call_ended/call_analyzed events. It verified terminal metrics, deduplication,
  one pending end notification, no stored transcript, no job and no callback.
- Signature tampering, expired signature, foreign identity, misleading length
  header, >1 MiB webhook and >64 KiB booking request cases passed.
- Frontend `tsc -b` and targeted backend TypeScript check passed. Scoped ESLint and
  git diff whitespace checks passed.
- The existing separate native PostgreSQL integration tests were not run:
  embedded-postgres cannot start because libicuuc.so.60 is absent. They remain
  in the suite; no test was weakened or rewritten to hide that limitation.

These tests verify code, not LLM compliance or audio performance. No real booking,
provider test call, message, agent update, migration or deployment was performed.

## Required provider simulation before release

Use a separate test agent with mocked tools and synthetic people/locations.
Never point its createBooking or requestCallback at production. Retell test UI
must be verified to mock all mutations before starting any conversation.

| Scenario | Expected behavior |
| --- | --- |
| Earliest washer visit, brand unknown | Coverage/eligibility, then calendar today without waiting after the progress sentence; bounded next-day search if empty; no brand loop |
| Dryer window selected, noisy conversation | Retain details, one clarification, consented callback if needed; selected time never becomes booked by inference |
| Repeat caller asks whether 1–3 is confirmed | Explain inability to verify previous status; lookupCustomer true is not appointment evidence; no duplicate new booking |
| Clear final consent after complete readback | One createBooking call with agreed details; one confirmation only after confirmed:true plus jobId |
| Slot conflict, timeout or error | No success claim, no blind duplicate; offer only real returned alternatives or consented callback |
| Maintenance company requires company billing | Clarify direct payer; no invented ACH/link promise; no booking on unsupported company-billing terms |
| Three-second hangup | No booking attempt or callback consent inferred |
| Customer service only | Existing owner SMS route; no appointment intake or automatic consented callback |
| Silent caller | No invented request or booking consent |
| Explicit requested day | Calendar first; keep $89 waiver, coverage/eligibility and final consent unchanged |

Run audio simulations with background speech and a soft customer voice as well
as quiet speech. Check actual interruptions and responses, not only the selected
noise setting or a Retell Successful badge. Audio performance is still unverified.

## Release and existing-record recovery

1. Obtain deployed Worker source/version and compare the narrow changes. Record
   the exact version and the Retell published version before any release.
2. Complete the isolated simulations above; preserve one source-controlled current
   prompt and review the generated candidate diff. Do not publish a stale builder.
3. After authorization to release, deploy only the verified integrated changes.
4. Restore any missing lifecycle data by fetching the exact call from the
   authenticated Retell API, checking call ID/agent/destination/type and terminal
   status, then applying deduplicated lifecycle updates. Never mark a call ended
   from elapsed time alone and never create a booking during recovery.
5. Verify CRM end time/metrics and callback categories against provider events.
   Source changes, a green test suite or a deployment command alone do not prove
   that production is running the fix.

Automated production reconciliation, historical record recovery and provider
audio simulations are not implemented or performed by this preparation branch.
