# Ordered and Got Parts on an order

Live since Dec 30, 2026, 3:07 PM (Indianapolis): Worker 42876ca9 (before: 75903ff9), site main fa40fea with `assets/index-part-marks-20261230.js` and `.css`.

The owner puts these two marks on an order by hand, as the tags with the same names in Workiz: Ordered when the part is bought from the supplier, Got Parts when it has arrived.
Two buttons under Navigate, Call, Text and ETA in the open order; one tap puts a mark on, another takes it off. The marks show in Upcoming, History and in the client's orders.

- Both can stand together, as in Workiz: Got Parts does not take Ordered off, so an order with two parts can say both.
- They are not a status. An order stays Scheduled, On site and so on; nothing is set by itself, also not by a payment.
- The colours are the ones of the tags in Workiz (`#37d34d` and `#198218`, looked up Dec 30, 2026). The text on the light green is dark, because white is hard to read there.
- Nothing is copied to or from Workiz. The link does not know about the marks and is not started by them.
- Marks set on another device appear within half a minute, or when the CRM is opened again. A technician sees and changes only their own orders.

## Code
`worker/partMarks.ts` (`GET /api/part-marks`, `POST /api/jobs/:id/part-marks` with `{"mark":"ordered"|"got","on":true|false}`), `src/PartMarks.tsx`, `src/partMarksStore.ts`, `src/PartMarks.css`.
Table `job_part_marks`, one row per marked order, created by the server at the first use. `jobs` is never written, so statistics, Nestwise and the Workiz link are not affected.

## Checks
`node --test scripts/part-marks.test.mjs` runs the real Worker on an in-memory PostgreSQL. `scripts/part-marks.browser.mjs` walks through it in Chrome on the files that would be released.
Both run on GitHub for this branch: on today's live site alone, and together with the client signature and the computer layout, patched in either order.

## Release, only after the owner's yes
The live Worker and the live site have code that is in no branch, so copies of the live files are patched, never a plain build. Take whatever is live at that moment.
1. Server first (an older site ignores it): `node scripts/part-marks-live-patch.mjs <live-worker.js> <output.js>`, then promote. It stops if the live code is not what it expects.
2. Site: `node scripts/part-marks-web-patch.mjs` on the script and the style that `index.html` on `main` loads, under new file names; `index.html` points to them. `booking.html` is not touched.
3. Check: the number of orders is unchanged, an order opens, the marks are offered.

Undo: revert the commit on `main`; the Worker can stay, or promote the version that was active before. The table can stay.
