# Clients without orders

Status: live since Dec 28, 2026, 10:10 PM (Indianapolis). Worker e0b5fd5a (rollback e66beef0), deployed with Cloudflare "Edit code": the two
insertions of `scripts/clients-live-patch.mjs`, read back and compared. Site: main e35ef5c, `assets/index-clients-20261228.js`.

Until now a client existed in the CRM only through an order. This adds a separate list, so clients can be brought from Workiz.

- Table `crm_clients` (created on first use). Nothing is written to `jobs`, so statistics, Nestwise, notifications, Emily's
  calendar and the Workiz link never see these clients, and no message goes to anyone.
- Owner only: `GET /api/clients`, `POST /api/clients/import` (`source`, `batch`, `clients`, `dry_run`), `PATCH /api/clients/:id`,
  `DELETE /api/clients/import/:batch` (takes one import back).
- An import only adds. It skips a client whose phone is in an order, or in the list at the same house number.
- Site: the Clients page shows them under "No orders here yet"; the New job form finds them by name, phone and address.
  Once a client has an order with the same phone, only the order's client card is shown.

Release: server first (`scripts/crm-code-release.py` to read the live bundle, `scripts/clients-live-patch.mjs`, release), then the site.
With an older server the site simply shows no such clients.
Undo: `DELETE /api/clients/import/<batch>`, or roll the Worker back; `drop table crm_clients` removes the list.
Tests: `node --test scripts/clients.test.mjs` (or with `CLIENTS_TEST_PSQL` and no installed packages).
No client data belongs in this repository: it is public.

Site release: `scripts/clients-web-patch.mjs` puts the same change into the exact live site bundle of Dec 27, 2026 (a fresh build of
`redesign/practical-ui` is not byte for byte the live one).
