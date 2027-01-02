# Statistics: an order counts in the month it was created in

Live since Jan 2, 2027, 6:20 AM (Indianapolis), on the owner's yes: Worker e8f43fbe-f127-4d65-ba6d-1502210ebba1 (the version before, 258bb71e, plus exactly the 21 lines), site main 976eb0a. The next CRM release has to be built on these two.
Undo: Cloudflare > alex-crm-api > Deployments > promote 258bb71e-1d55-4603-9e26-6d5bf1c2d4df and open Statistics once; `git revert 976eb0a` on `main`.
Checked live: January 0 orders (was 10), December 49 (was 42), 16 lists of four months against a separate count from the raw orders, two orders of Oct 31 in the evening, the sums over all months and the money of every month unchanged, 227 orders identical before and after.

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

# Test orders are never counted
Live since Jan 2, 2027, 6:36 AM (Indianapolis): Worker 163fe0b5-ae4c-4e59-8246-59408608a737 (e8f43fbe plus 12 lines), site main 1e5a1b5. The next CRM release has to be built on these two.
Undo: promote e8f43fbe-f127-4d65-ba6d-1502210ebba1 and open Statistics once; `git revert 1e5a1b5` on `main`.
Checked live: 24 lists of six months against a separate count, no test order inside, 213 real orders = the sum of the months, money and orders unchanged, History still shows 203 orders.
The owner's rule of Jan 2, 2027. An order is a test when the client's phone is the company's own number, (463) 248-8429. All 14 test orders had it and none of the other 213 orders did. The name is not used: nobody's order is guessed to be a test.
- To make a test order: book it with that number. Nothing else to do; it is in no figure from the first minute. When it is canceled, it also disappears from the lists. To make it a real one, correct the phone.
- Left out of: Orders by source and its chart, Orders created this month and its lists, Orders without a parts receipt, Calls that became orders (the call that made a test order) and New orders by source, Profit on finished orders.
- Not touched: the money. A payment on a test order, and a part bought for one, still counts in Received and Parts.
- One rule in `shared/testOrders.ts`; the site hides by it (it replaced the list of 14 ids), the server has the same number in `worker/statisticsStorage.ts` (version 8) and `worker/closedOrderProfit.ts`, and a test compares them.
Release: `scripts/test-orders-live-patch.mjs` (11 lines and one insertion) on e8f43fbe and `scripts/test-orders-web-patch.mjs` on 976eb0a.
