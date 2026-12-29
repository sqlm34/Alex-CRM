# Past orders from Workiz

Status: live since Dec 29, 2026, 6:55 AM (Indianapolis). Worker 057d58e2 (rollback e0b5fd5a), deployed with Cloudflare "Edit code": the two
insertions of `scripts/past-orders-live-patch.mjs`, read back and compared. Site: main aea420b, `assets/index-history-20261229.js`.
Import `workiz-history-20261229`: 1,246 orders stored, 1,081 shown, 165 are CRM orders already.

Shows a client's old Workiz jobs in the client's card, under "Past orders from Workiz": date, appliance, status, problem, line items,
total and payments, notes, tags, and a link to the job in Workiz. Photos can't be read through the Workiz API, so they stay in Workiz.

- Table `crm_past_orders` (created on first use). Nothing is written to `jobs`, so statistics, Nestwise, notifications, Emily's
  calendar and the Workiz link never see these orders, and no message goes to anyone. Workiz is only read.
- Owner only: `GET /api/past-orders` (what is stored, per import), `POST /api/past-orders/find` (`client`, `phone`),
  `POST /api/past-orders/import` (`batch`, `from`, `to`, `page`, `skip_clients`, `dry_run`), `DELETE /api/past-orders/import/:batch`.
- The server reads Workiz itself with the key it already has (`WORKIZ_API_KEY`, read access to jobs): one page of 100 jobs per
  request, at most a year per request, jobs dated before today only. Repeating a page adds nothing.
- A visit that is also a CRM order is stored but not shown: same phone and same day, or up to three days apart when that CRM order
  has no other pair. `unmatched` in the import answer lists jobs whose client has no card in the CRM.
- The confirmation code of a payment is not stored.

Release (needs the owner's yes): server first (`scripts/past-orders-live-patch.mjs` on the live bundle, which has the client directory
and the Workiz link), then the site (`scripts/past-orders-web-patch.mjs` on the live bundle of main e35ef5c). With an older server the
site simply shows no history. Then `dry_run` for every page, look, and import with one batch name.
Undo: `DELETE /api/past-orders/import/<batch>`, or roll the Worker back; `drop table crm_past_orders` removes everything.
Tests: `node --test scripts/past-orders.test.mjs` (or with `HISTORY_TEST_PSQL` and no installed packages).
No client data belongs in this repository: it is public.
