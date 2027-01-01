# Paid and Refund on the lines of an order

Live since Dec 31, 2026, 8:10 PM (Indianapolis), together with the invoice fix: site main 455ea8a (files cf891b4) with `assets/index-line-payments-20261231.js/.css` and `assets/invoice-20261231.css`, `desktop-20261230.css` still linked; Worker ada7142f.
Undo: `git revert 455ea8a` on `main`; promote Worker 42876ca9 (a70c49d6 is the same release without the evening date fix). The table `job_payment_lines` can stay.
Checked live: 227 orders identical before and after, the Invoice window at computer and phone width, Paid on a paid order, "Choose what it was for" on a part-paid one, the PDF mailed to the owner's own canceled test order. Not checked: a real phone, a new payment or refund on the live CRM.

Each line under Work and parts says by itself what happened to its money:
- **Paid** (green): the line is paid in full.
- **Part paid $100.00** (amber): only a part of it is in, or its price went up after it was paid.
- **Refund** (red): the payment for it was voided with "I actually returned money to the customer". A part that went back shows its amount.

## When a line is marked
Only when it is certain: the whole order is paid, the order has one priced line, or the payment was saved together with its lines.
- In Take payment the ticks are now saved with the payment. A typed amount ticks a line by itself when it can only mean that line: the exact price of one open line, everything that is left, or the only open line. The tick is visible before saving and can be taken off. Several lines with the same price: no guess.
- One line ticked and a smaller amount typed: a part of that line. "All that is left" and "Agreed for today" (the client's signature) tick their lines too. A paid line cannot be ticked again. Tap to Pay works the same way.
- An amount that fits no line marks nothing. Under the payment stands "Choose what it was for"; the same button corrects a mistake later. It changes only the marks.
- Orders from before: fully paid ones say Paid on every line, partly paid ones stay unmarked until the lines are chosen under the payment.
- Discount and tax are inside the price of a line, so they need nothing extra.
- A price that went down keeps Paid. A deleted line takes its mark with it; the payment still says what it was for.

## Void and refund
The CRM already asks what happened when a payment is voided. Returned money is a refund: the lines say Refund and the payment says "refunded". A wrong entry or "unsure" is not: the mark goes away and the payment says "voided", as before.
A payment for several lines can only be voided whole. When only the parts money went back: void it as returned, then save the labor money again; the part says Refund and the labor Paid. This is how it worked before, nothing about it is changed.
Voids from before Dec 4, 2026 have no reason of that kind, so they are never called a refund here.

## Code
`shared/linePayments.ts` (the rules), `src/useLinePayments.ts`, `src/LinePayments.tsx`, `src/LinePayments.css`, `worker/paymentLines.ts` (`GET` and `POST /api/jobs/:id/payment-lines`).
Table `job_payment_lines`, one row per payment with chosen lines, created by the server at the first use. `jobs`, `offline_payments` and Stripe attempts are never written, so statistics, Nestwise, invoices and the Workiz link are not affected.
The payment is saved first, the way it always was, and its lines after that. If the second step fails, the payment stands and the order says so.

## Checks
`node --test scripts/line-payments.test.mjs` runs the rules and the real Worker on an in-memory PostgreSQL. `scripts/line-payments.browser.mjs` walks through it in Chrome on the files that would be released. Both run on GitHub for this branch, with the client signature and the part marks.
Not covered: a real phone, a real Stripe tap (the walk imitates the reader and Stripe's answer), the live server.

## Release, only after the owner's yes, and after the part marks
Copies of the live files are patched, never a plain build. Take whatever is live at that moment.
1. Server first (an older site ignores it): `node scripts/line-payments-live-patch.mjs <live-worker.js> <output.js>`, then promote. It stops if the live code is not what it expects.
2. Site: `node scripts/line-payments-web-patch.mjs` on the script and the first style that `index.html` on `main` loads, under new file names; `index.html` points to them and keeps `desktop-20261230.css`. `booking.html` is not touched.
3. Check: the number of orders is unchanged, a paid order says Paid on its lines, a partly paid one offers "Choose what it was for".

Undo: revert the commit on `main`; the Worker and the table can stay.
