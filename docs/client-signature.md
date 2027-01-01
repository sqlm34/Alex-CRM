# The client's signature before payment

After the diagnosis the technician opens the order, Money, **Get the signature by text**, writes what was found and presses **Text the client**.
The phone's own SMS app opens with the text and a private link; the technician presses Send. The client reads the diagnosis, the repair and the
price, signs with a finger and presses **Sign and approve**. The order shows the signature within seconds and the owner's phone gets a push.
Before sending, the technician ticks what is paid today, before the repair (parts are ticked at first).
**Take payment** reminds about a missing signature but never blocks taking money. No card data and no payment is involved.

## The order of payments
One signature covers the whole repair and says when each part of the money is due.

1. **Agrees, the part has to be ordered.** The page shows, for example, $340.00 in total, $165.00 today and $175.00 when the repair is finished. After signing the main button is
   **Take payment $165.00**; the payment screen has a button with that amount, the amount itself is never filled in by itself. Then the main button becomes **Repair day**: a later day
   saved there also returns the order from on site to scheduled (and Workiz follows, as for any change of the visit). On that day the usual buttons ask for the $175.00.
2. **Agrees, the part is in the van.** Tick every line, all $340.00 is due today. Untick every line, and all of it is due at the end.
3. **Declines.** **Client declined the repair** keeps the quote in the order, closes the unsigned link, leaves one line, Service call (its price from the price book, else $89.00),
   and opens the payment. The label and pricing version are the ones the statistics already know as a visit without a repair.
   If the client agrees later, **put it back** returns the quote; a fee already paid stays, because the published terms credit it only for an approval at the same visit.
4. **The price changes after the part is paid.** A new signature shows what is already paid, what is due today and what is left.
5. **The client cancels after paying for the part.** The money is returned outside the CRM and the payment is voided, as before. Voided money no longer counts, the amounts return,
   the signature stands, and **Client declined the repair** is offered again. The owner decided (Dec 30) that the client's page says nothing about this case.

If a service call line stands beside a repair and nothing is paid, the sheet offers to take it off, because the fee is waived for a repair approved at the visit. The invoice and
its email are unchanged: they show the total, the payments and the balance.

## What is kept
Table `job_approvals`, one row per request (created by the server at the first use; `jobs` is not changed):
the diagnosis, every line, the total and the order of payments exactly as the page showed them, the agreement sentence, the typed name, the drawing as points, the server's time,
the phone number the text was prepared for, the network address and the browser. A declined quote is a row of the same table. A signed row is never changed. It is deleted only together with its order.

- One open link per order. Editing the diagnosis or the price before signing keeps the link, and the page shows the newest text. If something changed while
  the client was reading, nothing is signed: the page shows the new version and asks to sign again.
- If the work or the price changes after signing, the order says so and offers a new signature. The old one stays under "Earlier".
- The link has about 118 random bits after `#`, so it never reaches a web server log. Unsigned links end after 30 days or when the order is canceled.
  A signed link keeps showing the signed page, for the client and for printing.
- Item descriptions are not shown to the client, as on the invoice.

## Why the text goes from the technician's phone
The Worker's Twilio settings send sign-in codes only. Automatic texts to clients from a US number need A2P 10DLC registration and paid messages.
The phone's own SMS app costs nothing extra and the client sees the number they already know.

## Code
`shared/clientApproval.ts`, `worker/clientApproval.ts` (routes `/api/jobs/:id/approval` and `/api/public/approval/:secret`), `src/ClientApproval.tsx`, `public/sign/`.

## Checks
`node --test scripts/client-approval.test.mjs` runs the real Worker on an in-memory PostgreSQL. `scripts/client-approval.browser.mjs` walks through it in Chromium on
the live site files after the patch. Both run on GitHub for this branch, the first one also on a server bundle after the live patch.

## Live since Dec 30, 2026, 2:59 PM
Released on the owner's word. Server first: Worker 75903ff9 (undo: promote bc62508d; the new table can stay). It is the live code of that moment plus the three pieces and nothing else
(compared by hash), with the same 71 bindings. Then the site: `main` ed922f1 (files) and 5c30a8e (index.html), script and style `assets/index-client-signature-20261230.*`, the page in `sign/`;
`assets/desktop-20261230.css` stays linked. Undo: revert 5c30a8e.
Checked live: the same 223 orders before and after, orders open, the sheet counts a part that was already paid, `/sign/` without a secret says "Link not found", data without a sign-in answers 401.
Not tried yet: a signature on the live CRM, the SMS app from the Android app, the push. The next patch starts from this base.

## How it was released
The live Worker and the live site have code that is in no branch, so copies of the live files are patched, never a plain build.
Other CRM changes are released the same day (hide test orders, schedule scroll), so take whatever `index.html` on `main` loads and whatever Worker is active at that moment.
Order: server first (an older site ignores it), then the site.
0. The Cloudflare editor freezes when long text is typed into it and indents typed lines. Paste the pieces from `--print` (each is one line), from the bottom of the file up, press Save, not Deploy, compare the saved version, then promote it.
1. Server, base the active Worker (Dec 30 morning: bc62508d): `node scripts/approval-live-patch.mjs <live-worker.js> <output.js>` (or `--print` for the pieces), then promote.
   It stops if the live code is not what it expects. Undo: promote the version that was active before. The table can stay.
2. Site, base the current `main` (Dec 30, 2:42 PM: e830b26): `node scripts/approval-web-patch.mjs` on its script and style files (`assets/index-desktop-20261230.js`, `assets/index-DJ1g6V8G.css`) under new file names, `index.html`
   points to them, and copy `public/sign`. Undo: revert the commit. `/booking` has its own files and is not touched.
3. Check: orders count and hash unchanged, an old order opens, `/sign/` answers "Link not found" without a secret, one signature on a test order with the owner's yes.

## Tried by the owner, Dec 30, 2026
Test order 225 on the live CRM: the text from the phone, the client page and the finger signature all worked (signed 3:11 PM). The order
was then canceled and hidden; the site is now main e3f12f6, `assets/index-hide-test-225-20261230.js` (undo: revert e3f12f6).

## The large field, Dec 31, 2026 (8:50 PM)
The owner asked for a large rectangle, because clients could not hit the field with a finger. Only the page in `sign/` changed; the server and the CRM did not.
The field was about 320 x 116 on a phone; now it is as wide as the sheet and half of the screen high (260 to 440), sideways the whole width. The page scales the finished drawing,
without changing its shape, into the 1000 x 360 box that the server checks and the order shows. Turning the phone keeps the drawing.
Checks: `scripts/signature-field.browser.mjs` (workflow "Signature field checks"), 14 screens, Chromium and WebKit. Not tried on a real phone.
Live: `main` 666b79d and the next commit, which only changes `?v=` in `sign/index.html`. Undo: revert both. After a push wait about a minute before opening a file under
its new `?v=` address: opened too early, the old file stays cached under the new address.
Then one more: the red hint under the field goes away with the first touch (before, it stayed until the next press, though the signature was accepted). Undo: revert that commit alone.
