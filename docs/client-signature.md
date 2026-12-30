# The client's signature before payment

After the diagnosis the technician opens the order, Money, **Get the signature by text**, writes what was found and presses **Text the client**.
The phone's own SMS app opens with the text and a private link; the technician presses Send. The client reads the diagnosis, the repair and the
price, signs with a finger and presses **Sign and approve**. The order shows the signature within seconds and the owner's phone gets a push.
**Take payment** reminds about a missing signature but never blocks taking money. No card data and no payment is involved.

## What is kept
Table `job_approvals`, one row per request (created by the server at the first use; `jobs` is not changed):
the diagnosis, every line and the total exactly as the page showed them, the agreement sentence, the typed name, the drawing as points, the server's time,
the phone number the text was prepared for, the network address and the browser. A signed row is never changed. It is deleted only together with its order.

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

## Release, only after the owner's yes
The live Worker and the live site have code that is in no branch, so copies of the live files are patched, never a plain build.
Other CRM changes are released the same day (hide test orders, schedule scroll), so take whatever `index.html` on `main` loads and whatever Worker is active at that moment;
the site patch was also tried on `assets/index-hide-tests-20261230.js`.
Order: server first (an older site ignores it), then the site.
1. Server, base the active Worker (Dec 30 morning: bc62508d): `node scripts/approval-live-patch.mjs <live-worker.js> <output.js>` (or `--print` for the pieces), then promote.
   It stops if the live code is not what it expects. Undo: promote the version that was active before. The table can stay.
2. Site, base the current `main` (Dec 30 morning: 3074964): `node scripts/approval-web-patch.mjs` on its script and style files (Dec 30 morning: `assets/index-claude-20261230.js`, `assets/index-DJ1g6V8G.css`) under new file names, `index.html`
   points to them, and copy `public/sign`. Undo: revert the commit. `/booking` has its own files and is not touched.
3. Check: orders count and hash unchanged, an old order opens, `/sign/` answers "Link not found" without a secret, one signature on a test order with the owner's yes.
