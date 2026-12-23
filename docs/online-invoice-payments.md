# Online card payment for invoices

Job > Finance > **Create Invoice** opens the invoice screen (number, client, total, due,
invoice date, due date, items, payments, signatures). **Send invoice** offers *Send text*,
*Send email* and *Copy payment link*, for the whole balance or a deposit.

The client opens `https://aleksappliancerepair.com/pay/#<token>`, sees that one invoice,
types the card into Stripe's own form, signs and pays. The payment appears in the order as
"Card online"; the owner gets a push notification and an email.

## How it is built

- `pay/index.html` + `src/pay/`: a small separate page, without React or the CRM bundle.
- `worker/onlineInvoice.ts`: links, public routes, signature, background closing and notices.
- `src/InvoiceScreen.tsx`, `src/useStaffInvoice.ts`: the staff side.
- `migrations/2026-12-23_online_invoice_payments.sql`: three additive tables
  (`job_invoices`, `invoice_payment_links`, `invoice_payment_signatures`) and one index.

Money goes through the existing `stripe_payment_attempts` ledger and its recorder, with
`metadata.channel = 'online_invoice'`. The payment keeps `source = 'stripe_terminal'`, the value
Statistics and the Nestwise outbox already understand, so both count it once.

## Safety rules

- Card data never reaches the CRM. The page loads Stripe.js from js.stripe.com only.
- The amount always comes from the order on the server. The page sends back the version it
  showed; if the order changed, nothing is charged and the client reviews the new invoice.
- A PaymentIntent is created only when the client presses Pay. The idempotency key and the
  "one active attempt per job" index make a double tap or a second phone the same charge.
- A new link, "Turn off", cash or Tap to Pay first cancels the open PaymentIntent at Stripe.
- An abandoned attempt is closed by the cron after 20 minutes, after asking Stripe for its
  true status. A payment that succeeded unnoticed is recorded at that moment.
- If the order changed while the client was paying and the money no longer fits, the attempt
  becomes `reconciliation_required`, the staff screen says so and the owner is emailed.
- The token is 144 random bits after `#`, so it is not sent to web servers or other sites.
  Links live 30 days. Replaced, expired and canceled links show nothing about the order.
- The signature is stored as points with the name, time, amount, agreed text, a snapshot of
  the invoice, IP address and browser.

Text messages open in the phone's own SMS app, so they come from the owner's number and need
no carrier registration. Sending them from Twilio automatically would need A2P 10DLC first.

## Not included

- Refunds are made in Stripe. As with Tap to Pay today, the CRM does not mark them by itself.
- Apple Pay and Google Pay need the domain registered in Stripe first.

## Switches

Off unless `ONLINE_INVOICE_PAYMENTS_ENABLED` is exactly `true` and `STRIPE_PUBLISHABLE_KEY`
belongs to the same mode (live or test) as `STRIPE_SECRET_KEY`. While off, the CRM button only
saves the invoice totals, as before. `ONLINE_INVOICE_PAGE_URL` optionally replaces the page address.

## Checks

- `node --test scripts/online-invoice.test.mjs` runs the real Worker with an in-memory
  PostgreSQL and a synthetic Stripe.
- `node scripts/online-invoice-browser.mjs` walks the whole flow in Chromium and saves
  pictures to `artifacts/online-invoice`.
- Not yet done: a payment against Stripe's real test mode.

## Release, only with the owner's approval

1. Pay once in Stripe **test mode** on a separate test Worker and database: success, decline
   (4000 0000 0000 0002) and bank confirmation (4000 0027 6000 3184).
2. Back up the CRM database, then apply the migration. It changes no existing table.
3. The live Worker and the live web bundle contain code that `source` does not. Do not deploy a
   plain build of this branch: patch copies of the live files, as earlier releases did.
4. `scripts/crm-code-release.py` keeps existing bindings and cannot add one. The two new
   variables need a reviewed extension that checks every other binding is unchanged.
5. Publish `/pay/` and its assets first, then the Worker with the switch off, then the web
   bundle, then turn the switch on.
6. Confirm that the Stripe webhook still delivers `payment_intent.succeeded`.

Rollback: set the switch to `false`. Recorded payments and signatures stay.
