# The database sleeps when there is nothing to do

Live since Jan 1, 2027, 4:18 PM, on the owner's yes: Worker 258bb71e-1d55-4603-9e26-6d5bf1c2d4df (the version before this change, 3a4a2851, plus exactly the three pieces). No site change.
Undo: Cloudflare > alex-crm-api > Deployments > promote 3a4a2851-7bd6-4073-8652-441a4f56d4c7.
The next CRM release has to be built on 258bb71e, or this is lost and the database is awake around the clock again.

Neon charges for the hours the database is awake, and it falls asleep after 5 quiet minutes. The Worker's schedule (`*/5 * * * *`) asked it something every 5 minutes, so it never slept: 24 hours a day, also at night.

`worker/quietDb.ts` stands in front of that run. The run still starts every 5 minutes and still looks at Workiz every time. It opens the database only when
- something was saved through the CRM, the website, Emily or a connector in the last 15 minutes (Claude and ChatGPT ask the booking connector for its list of tools about twice an hour; that saves nothing and does not count),
- Workiz shows a visit or time off the last run has not seen,
- a client message, a repeated Workiz copy or a Nestwise event is due,
- the last full run was an hour ago,
- or anything is unclear (no notes, Workiz or the storage does not answer). Then it works exactly as before.

What changes: the first request after a quiet spell waits for the database to wake, usually under a second. Something nobody thought of is picked up within an hour instead of 5 minutes.
Notes: two small objects in the private attachments bucket, `system/quiet-db/state.json` and `change.json` (times and one fingerprint, no client data).

## Checks
`node --test scripts/quiet-db.test.mjs` (the rules with a real PostgreSQL and the real Workiz link), `node --test scripts/quiet-db-worker.test.mjs` (the whole Worker through a quiet night). On GitHub both run for this branch, the second one also on the bundle as it is live plus this change.

## Release
`node scripts/quiet-db-live-patch.mjs <live-worker.js> <output.js>` or `--print` for the pieces. It stops if the live code is not what it expects. No site change.
Off without a release of code: variable `QUIET_DB=off`. Undo: promote the version before.
After it: the Worker log says "Quiet database: full run, <why>" for every opened run, nothing for a quiet one, and "Quiet database: change, api/jobs" for a change (the first two parts of the address).
