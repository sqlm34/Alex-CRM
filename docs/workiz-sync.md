# CRM and Workiz link

Status: live since Dec 28, 2026, 9:34 PM (Indianapolis), from commit 815c6bc. Checked on the real Workiz with test orders:
CRM to Workiz new, moved and canceled; Workiz to CRM new and canceled. Workiz sent the test client no message.

## What it does
- CRM to Workiz: every active order from today on (website, Emily, MCP, entered by hand) becomes a Workiz job with the
  client's name, phone, email, address, problem, time and technician. A new time or a cancellation in the CRM follows.
- Workiz to CRM: every open Workiz job from today on, up to 60 days ahead, becomes a CRM order with the client's name,
  phone, email, address, appliance, problem and time. Its job notes say `From Workiz, job <number>`, its source reads "Phone".
  A new time or a cancellation in Workiz follows, unless the same order was changed in the CRM, or, for a cancellation, has a
  payment. An order marked Done in Workiz stays as it is in the CRM.
- The CRM sends the client nothing about these orders: they are never enrolled in booking notifications.
- Workiz time that is not a CRM order (time off, jobs left for the owner to look at) is held as time off with the reason
  "Workiz". The website, Emily, MCP and the manual order form already respect orders and time off, so they stop offering it.
- Time off entered in the CRM is copied to Workiz for all technicians, and removed when it is removed in the CRM.
- Runs about 4 seconds after an order or time off changes in the CRM, when someone looks at free times (at most once a minute),
  and every 5 minutes by cron.

## Safeguards
- A visit that is in both systems (same phone or same full name, same day, overlapping time) is linked, not copied again, in
  either direction. An order that came from Workiz is linked from its first moment, so it never goes back as a new job.
- The same client on the same day at another time, or with a canceled CRM order at that time, may be one visit entered twice.
  Such a Workiz job is not copied; its time stays held and the owner gets one email.
- The CRM order and its link are written by one database statement. At most 5 Workiz jobs become orders per run.
- Each copy carries the line `CRM order <id>`; after a lost answer the copy is found by it instead of being made twice.
- If Workiz can't be read completely, no time is freed in the CRM.
- One failed order doesn't stop the others. Retries after 5, 15 and then 60 minutes. The owner gets one email per refused
  order, and one if the whole link is down for about half an hour.
- Workiz jobs that existed first are never canceled when a CRM order is deleted. Foreign Workiz time off is never changed.

## Closed orders
- An order marked Done in the CRM stays open in Workiz. Until its visit begins, its time stays taken for everybody else, in a
  row `workiz:closed:<date>:<window>|<order id>|`. Once the visit began, no "Workiz" time off is left for it on the schedule.
- The check in `getBookedBookingWindows` passes over that row for the same order only, so the owner can open it again
  (Status: Done > Scheduled). Another client's order, a Workiz visit that is not in the CRM, or time off still stops it.
- Live since Dec 29, 2026, 1:15 PM (Indianapolis), Worker 6fe43acb-580d-46d0-8e07-8f1f148d50df, rollback
  4c25557f-5a56-4834-a0c0-e8ce12c0d458. Put into the live code with the replacements in
  `scripts/reopen-closed-order-live-patch.mjs` (the bundle has them on one line each; the source here reads the same).
  Checked live with a test order: closed, its time still taken, opened again, canceled.

## Blocked clients (live since Dec 29, 2026, 3:22 PM Indianapolis)
- The owner's list (CRM > Calls > Emily settings > Blocked numbers) refuses phone calls to Emily and also refuses
  bookings from the website, its voice assistant and the ChatGPT plugin (`worker/blockedClients.ts`).
- On the website a client is also known by the email of an earlier order made with a blocked number, not only by the number.
- Workiz has no such setting for online booking (looked Dec 29). A job booked there by a blocked client is canceled at the next
  run, never becomes a CRM order, its time is freed and the owner gets one email. If the cancel fails, the time stays held.
- The list can't be read: bookings go on as before. The owner can still enter an order for a blocked client by hand in the CRM.
- A new number together with a new email is a new client for every one of these checks.
- Worker 11466be8-e872-4bb2-b78b-321d95e9d2bb, rollback 6fe43acb-580d-46d0-8e07-8f1f148d50df. Put into the live code with the six
  replacements in `scripts/blocked-clients-live-patch.mjs`; the saved code was compared with the expected one before it went live.
  Tried live Dec 29, 3:40 PM with a made-up number: the Workiz job was canceled at the next run and one email arrived; an ordinary
  test job became a CRM order. The website, voice assistant and ChatGPT refusals have been tested on copies only.
- Runs look 60 days ahead (`horizonDays`), so a job booked further out is carried or canceled only once it is that close.

## Not covered
- Orders that started in the CRM don't follow changes made in Workiz to their copy (moved, canceled, edited), because an order
  booked on the website would then email the client. The new Workiz time is still held in the CRM.
- Name, phone, address or notes edited after copying, prices, payments, photos, completion.
- Two clients who take the same time within the same few moments, before a run has finished.
- Workiz leads and jobs without a date. Online booking is set to "Create job" (seen Dec 28), so its visits are carried; with
  "Require approval" they would not be until approved.
- No push notification from the CRM for an order that came from Workiz.
- Entering the same visit by hand in both systems is no longer needed while the link is live, and can make a duplicate.

## Switches
- Secret `WORKIZ_API_KEY`: a Workiz API v2 key with read access to jobs, users, job types and time off, write access to jobs
  and time off. Without it nothing runs and no table is created.
- `POST /api/workiz-sync` (owner session) `{"mode":"off"|"observe"|"live"}`; `GET` shows the last run, errors and waiting orders.
  `observe` reads Workiz and reports what it would do. `off` removes the "Workiz" time off and stops everything.

## Database
Two new tables, created on the first mode change: `workiz_sync_settings`, `workiz_links`. No existing table is altered. Rows
with ids starting `workiz:` are added to `availability_blocks`. Orders from Workiz are ordinary new rows in `jobs`.

## Release (needs the owner's yes)
1. (Node 22.13 or newer, no installed packages.) Read the live bundle with `scripts/crm-code-release.py`, patch it with `scripts/workiz-sync-live-patch.mjs`, release it.
   The code is inert at this point. The patch script refuses to run if the live bundle doesn't match its anchors.
2. Confirm the newest Worker version is the active one, then the owner adds the secret `WORKIZ_API_KEY` in Cloudflare.
3. `observe`: compare `pending` (to Workiz), `pendingImport` (to the CRM), `matched`, `unclear` and `blocks` with both calendars.
   Fix hand-made copies that don't match.
4. `live`, then check one test order each way with the owner's own phone, including whether Workiz messages the client.
   Stop the hourly mail watch and the copying by hand.

A later version of the link: the same steps. The patch script takes the installed link out of the live bundle, puts the new one in
its place, and stops if anything else about it was changed.

Undo: mode `off`, or delete the key in Workiz, or roll the Worker back to the previous version. Copies already made in
Workiz and in the CRM stay there. The two tables may stay or be dropped with `drop table workiz_links, workiz_sync_settings`.

## Tests
`node --test scripts/workiz-sync.test.mjs` (PGlite from dev dependencies), or against any empty PostgreSQL database without
installed packages: `WORKIZ_TEST_PSQL="host=... dbname=..." node --test scripts/workiz-sync.test.mjs`.
`node --test scripts/workiz-sync-live-patch.test.mjs` checks the release patch on a stand-in with the names of the live bundle.
