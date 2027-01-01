# The invoice: on the screen and in the PDF

Live since Dec 31, 2026, 8:10 PM (Indianapolis), together with Paid and Refund on the lines: site main 455ea8a (files cf891b4) with `assets/index-line-payments-20261231.js/.css` and `assets/invoice-20261231.css`, `desktop-20261230.css` still linked; Worker ada7142f.
Undo: `git revert 455ea8a` on `main`; promote Worker 42876ca9 (a70c49d6 is the same release without the evening date fix). The table `job_payment_lines` can stay.
Checked live: 227 orders identical before and after, the Invoice window at computer and phone width, Paid on a paid order, "Choose what it was for" on a part-paid one, the PDF mailed to the owner's own canceled test order. Not checked: a real phone, a new payment or refund on the live CRM.

**What was wrong**
- The Invoice window. Since the redesign of Dec 27, 2026 it has a limited height and scrolls inside. A grid row then takes the minimum height of its block (112 px for the addresses)
  instead of the height of its text, and the table was drawn over the end of the address. Always on a phone, where the two addresses stand under each other; on a computer only when the text needs more than 112 px.
- The PDF in the email to the client. It had fixed places: with two or more lines of work the payment history stood on the Terms, long names of parts ran over the prices, and long invoices ran off the page. It was like this before the redesign too.

**What is changed**
- `src/invoice.css`: the rows take the height of what they hold; prices stay on one line, long names wrap.
- `worker/invoicePdf.ts`: every block starts where the one above it ended, texts are measured with the real widths of the font and wrap, and what does not fit goes to the next page. The words, amounts and dates are the same as before.
- Due On in the window is the day of the visit (it was the day before), and the date on the PDF is the day in Indianapolis (in the evening it was tomorrow).
- Nothing in the database, no new setting. The text of the email is unchanged.

## Checks
`node --test scripts/invoice-pdf.test.mjs` sends invoices through the real Worker with an imitated mail service and measures every text and line of the PDF.
`scripts/invoice.browser.mjs` opens the Invoice window at nine sizes from 320 to 1920 px. Both also run on the files before the fix and have to see the overlap there.

## Release, only after the owner's yes
Copies of the live files are changed, never a plain build. The two parts do not depend on each other or on the paid lines (`claude/line-paid-marks`), any order works.
1. Site: `node scripts/invoice-site.mjs <copy of main> invoice-<date>` adds one small style file and one line in `index.html`. The live script and styles are not touched. Every later release has to keep that line.
2. Server: `node scripts/invoice-live-patch.mjs <live-worker.js> <output.js>`, then promote. It stops if the live code is not what it expects.

Undo: revert the commit on `main`; promote the Worker version that was active before.
