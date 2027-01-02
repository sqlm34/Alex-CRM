# Statistics: an order counts in the month it was created in

The owner's ask of Jan 2, 2027: January showed 10 orders although none had come in. They were created in December with a visit in January, and the page counted by the day of the visit.

Now Orders by source with its chart, Orders created this month with its lists, and Orders without a parts receipt go by the day the order was created, Indianapolis time. They agree with each other and with "New orders by source", which already did.
Unchanged: money received by the day of the payment, paid parts by the date of the receipt, calls by the day of the call, Profit on finished orders by the day the order was marked Done. The schedule and the orders are not written.
A line in a list says both days: "Created Dec 28, visit Jan 4".

An order from the website, Emily or a connector is created when it is booked. One copied from Workiz is created when the link copies it, within about five minutes of the booking. Past Workiz orders are in their own table and never counted.

## How
`worker/statisticsStorage.ts`, schema version 7. The first time the owner opens Statistics, the Worker replaces the functions and triggers and counts all months anew, in one transaction. It takes the mark of version 6 away. So when the Worker from before is promoted again, it finds no mark and puts its own counting back at the next opening, and this Worker does the same the other way round.

## Checks
`node --test scripts/statistics-created-month.test.mjs`: the edge of the month to the second, a moved visit, a January payment and receipt for a December order, every figure against its list, going back and forward. `STATISTICS_BUNDLE=<worker.js>` runs it on the bundle to be released.
`scripts/created-month.browser.mjs`: the page of the patched live site at 390 and 1280 px. Both run on GitHub for this branch.

## Release
1. Server: `node scripts/created-month-live-patch.mjs <live-worker.js> <output.js>` or `--print`: 21 lines, each replaced with one line. It stops if the live code is not what it expects.
2. Site: `node scripts/created-month-web-patch.mjs <copy of main>` adds `assets/index-created-month-20270102.js`, `index.html` points to it.
Undo: promote the Worker from before and open Statistics once; revert the commit on `main`.
