# CRM and Workiz link

Status: built and tested with made-up data on branch `feat/workiz-sync`. Not released. No key exists yet.

## What it does
- CRM to Workiz: every active order from today on (website, Emily, MCP, entered by hand) becomes a Workiz job with the
  client's name, phone, email, address, problem, time and technician. A new time or a cancellation in the CRM follows.
- Workiz to CRM: open Workiz jobs and Workiz time off appear in the CRM as time off with the reason "Workiz". The website,
  Emily, MCP and the manual order form already respect time off, so they stop offering it. Canceled or moved jobs free it.
- Time off entered in the CRM is copied to Workiz for all technicians, and removed when it is removed in the CRM.
- Runs about 4 seconds after an order or time off changes in the CRM, when someone looks at free times (at most once a minute),
  and every 5 minutes by cron.

## Safeguards
- An order that is already in Workiz (same phone, same day, overlapping time) is linked, not copied again.
- Each copy carries the line `CRM order <id>`; after a lost answer the copy is found by it instead of being made twice.
- If Workiz can't be read completely, no time is freed in the CRM.
- One failed order doesn't stop the others. Retries after 5, 15 and then 60 minutes. The owner gets one email per refused
  order, and one if the whole link is down for about half an hour.
- Workiz jobs that existed first are never canceled when a CRM order is deleted. Foreign Workiz time off is never changed.

## Not covered
- Changes made in Workiz to an order's own copy (moved, canceled, edited) don't change the CRM order. The new Workiz time is
  still held in the CRM.
- Name, phone, address or notes edited after copying, prices, payments, photos, completion.
- Two clients who take the same time within the same few moments, before a run has finished.
- Workiz bookings are held as time only; they don't become CRM orders.

## Switches
- Secret `WORKIZ_API_KEY`: a Workiz API v2 key with read access to jobs, users, job types and time off, write access to jobs
  and time off. Without it nothing runs and no table is created.
- `POST /api/workiz-sync` (owner session) `{"mode":"off"|"observe"|"live"}`; `GET` shows the last run, errors and waiting orders.
  `observe` reads Workiz and reports what it would do. `off` removes the "Workiz" time off and stops everything.

## Database
Two new tables, created on the first mode change: `workiz_sync_settings`, `workiz_links`. No existing table is altered. Rows
with ids starting `workiz:` are added to `availability_blocks`.

## Release (needs the owner's yes)
1. (Node 22.13 or newer, no installed packages.) Read the live bundle with `scripts/crm-code-release.py`, patch it with `scripts/workiz-sync-live-patch.mjs`, release it.
   The code is inert at this point. The patch script refuses to run if the live bundle doesn't match its anchors.
2. Confirm the newest Worker version is the active one, then the owner adds the secret `WORKIZ_API_KEY` in Cloudflare.
3. `observe`: compare `pending`, `matched` and `blocks` with both calendars. Fix hand-made copies that don't match.
4. `live`, then check one test order with the owner's own phone, including whether Workiz messages the client.

Undo: mode `off`, or delete the key in Workiz, or roll the Worker back to the previous version. Copies already made in
Workiz stay there. The two tables may stay or be dropped with `drop table workiz_links, workiz_sync_settings`.

## Tests
`node --test scripts/workiz-sync.test.mjs` (PGlite from dev dependencies), or against any empty PostgreSQL database without
installed packages: `WORKIZ_TEST_PSQL="host=... dbname=..." node --test scripts/workiz-sync.test.mjs`.
`node --test scripts/workiz-sync-live-patch.test.mjs` checks the release patch on a stand-in with the names of the live bundle.
