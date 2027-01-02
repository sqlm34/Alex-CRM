import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { isHiddenOrder, isTestOrder, ownPhone } from '../shared/testOrders.ts'
import { before, crm, load } from './fixtures/created-month-crm.mjs'

const page = async (statistics, sql, month) => {
  const data = await statistics.readStatistics(sql), report = data.reports.find(row => row.month === month), status = data.orderStatuses.find(row => row.month === month)
  const lists = {}
  for (const filter of ['all', 'complete', 'canceled', 'active']) lists[filter] = (await statistics.readStatisticsOrders(sql, month, filter)).orders.map(row => row.id)
  const missing = (await statistics.readOrdersWithoutReceipts(sql, month)).orders.map(row => row.id)
  const created = data.acquisition.orders.filter(row => row.month === month).reduce((sum, row) => sum + row.orders, 0)
  // Every figure on the page and the list it opens tell the same.
  assert.equal(report?.orders ?? 0, (status?.total ?? 0) - (status?.canceled ?? 0))
  assert.equal(report?.orders ?? 0, created)
  assert.equal(report?.orders ?? 0, (report?.days ?? []).reduce((sum, row) => sum + row.count, 0))
  assert.deepEqual([lists.all.length, lists.complete.length, lists.canceled.length, lists.active.length], [status?.total ?? 0, status?.completed ?? 0, status?.canceled ?? 0, status?.active ?? 0])
  assert.equal(report?.withoutReceipts ?? 0, missing.length)
  return { report, lists, missing, months: data.reports.map(row => row.month) }
}

test('an order counts in the month it was created in, whatever the day of the visit', async () => {
  const { db, sql } = await crm(), statistics = load()
  try {
    assert.equal((await db.query("select report->>'orders' as n from crm_monthly_statistics where month='2027-01-01'")).rows[0].n, '2', 'the old counting went by the visit')
    const december = await page(statistics, sql, '2026-12'), january = await page(statistics, sql, '2027-01')
    assert.deepEqual(december.lists.all, ['last', 'gone', 'moved', 'done'])
    assert.deepEqual(december.missing, ['moved', 'done'])
    assert.deepEqual(january.lists.all, ['first'])
    assert.deepEqual(january.report.days, [{ day: 1, count: 1, source: 'Google' }])
    assert.deepEqual(december.report.days.at(-1), { day: 31, count: 1, source: 'Phone' })
    assert.ok(!january.months.includes('2027-02'), 'a coming month with visits only is not in the list')
    const row = (await statistics.readStatisticsOrders(sql, '2026-12', 'all')).orders.find(order => order.id === 'moved')
    assert.deepEqual([row.created_on, row.service_date], ['2026-12-28', '2027-01-04'])

    // Work in January on a December order: the count stays in December, the money is January's.
    await db.exec(`update jobs set service_date='2027-01-20' where id='moved';
      update jobs set status='complete', payments='[{"id":"p","amount":200,"status":"succeeded","createdAt":"2027-01-20T15:00:00Z"}]' where id='moved';
      insert into parts_receipts values('r','moved','confirmed','{"date":"2027-01-10","currency":"USD","totalCents":5000}',null)`)
    const later = await page(statistics, sql, '2027-01'), kept = await page(statistics, sql, '2026-12')
    assert.deepEqual([later.report.orders, later.report.received, later.report.receivedParts, later.report.receivedNet], [1, 20000, 5000, 15000])
    assert.deepEqual([kept.report.orders, kept.lists.complete, kept.missing], [3, ['moved', 'done'], ['done']])
    assert.equal(kept.report.received, 0)

    // New, canceled and deleted orders move the saved month at once.
    await db.exec(`insert into jobs(id,customer,appliance,created_at,service_date,status) values('new','F','Washer','2027-01-02T16:00:00Z','2027-01-05','scheduled')`)
    assert.equal((await page(statistics, sql, '2027-01')).report.orders, 2)
    await db.exec("update jobs set status='canceled' where id='new'")
    assert.equal((await page(statistics, sql, '2027-01')).report.orders, 1)
    await db.exec("delete from jobs where id='new'")
    assert.deepEqual((await page(statistics, sql, '2027-01')).lists.all, ['first'])
  } finally { await db.close() }
})

test('orders and receipts are not written, and the Worker from before puts its counting back by itself', async () => {
  const { db, sql } = await crm()
  try {
    const source = async () => JSON.stringify((await db.query(`select (select jsonb_agg(to_jsonb(j) order by id) from jobs j) jobs,(select jsonb_agg(to_jsonb(r) order by id) from parts_receipts r) receipts`)).rows)
    const saved = async () => (await db.query("select to_char(month,'YYYY-MM') as month, report from crm_monthly_statistics order by month")).rows
    const marks = async () => (await db.query('select version from crm_statistics_schema order by 1')).rows.map(row => row.version)
    const orders = await source(), old = await saved()
    await load().ensureStatistics(sql)
    assert.deepEqual(await marks(), [8])
    const now = await saved()
    await load().ensureStatistics(sql)
    assert.deepEqual(await saved(), now)
    // The old Worker looks for version 6, finds none and installs its own.
    await db.exec(before)
    assert.deepEqual(await saved(), old)
    // This Worker again, in a fresh process.
    await load().ensureStatistics(sql)
    assert.deepEqual(await marks(), [8]); assert.deepEqual(await saved(), now)
    assert.equal(await source(), orders)
  } finally { await db.close() }
})

test('a test order, with the company number as the phone, is in no figure and no list; a client named Test is', async () => {
  const { db, sql } = await crm(), statistics = load()
  try {
    const before = await page(statistics, sql, '2027-01')
    await db.exec(`insert into jobs(id,customer,phone,appliance,created_at,service_date,status,booking_source_detail) values
      ('t1','TEST Aksenov','(463) 248-8429','Washer','2027-01-02T16:00:00Z','2027-01-05','scheduled',null),
      ('t2','Alex','+14632488429','Washer','2027-01-02T16:00:00Z','2027-01-05','canceled','phone_assistant'),
      ('t3','Anyone','463-248-8429','Washer','2027-01-02T16:00:00Z','2027-01-05','complete',null);
      insert into receptionist_calls values('c1','2027-01-02T16:00:00Z',now(),'t2','booked')`)
    const same = async () => { const now = await page(statistics, sql, '2027-01'); assert.deepEqual([now.lists, now.missing, now.report.orders, now.report.days], [before.lists, before.missing, before.report.orders, before.report.days]) }
    await same()
    assert.deepEqual((await statistics.readStatistics(sql)).acquisition.calls, [])
    // The number is corrected to a client's: it counts at once. And back.
    await db.exec("update jobs set phone='(317) 555-0123' where id='t1'")
    assert.deepEqual((await page(statistics, sql, '2027-01')).lists.active.sort(), ['first', 't1'])
    await db.exec("update jobs set phone='4632488429' where id='t1'")
    await same()
    // A name proves nothing.
    await db.exec("insert into jobs(id,customer,phone,appliance,created_at,service_date,status) values('real','Test Testerson','3175550123','Washer','2027-01-02T16:00:00Z','2027-01-05','scheduled'),('none','No phone',null,'Washer','2027-01-02T16:00:00Z','2027-01-05','scheduled')")
    assert.equal((await page(statistics, sql, '2027-01')).report.orders, before.report.orders + 2)
  } finally { await db.close() }
})

test('the site and the server use the same number, and only canceled test orders are hidden', () => {
  for (const file of ['statisticsStorage', 'closedOrderProfit']) assert.equal(readFileSync(new URL(`../worker/${file}.ts`, import.meta.url), 'utf8').split(`,10)${file === 'statisticsStorage' ? '=' : '<>'}'${ownPhone}'`).length, 2, file)
  for (const phone of ['(463) 248-8429', '+1 463 248 8429', '4632488429']) assert.ok(isTestOrder({ phone }))
  for (const phone of ['(463) 266-4687', '', null, undefined, '2488429']) assert.ok(!isTestOrder({ phone }))
  assert.ok(isHiddenOrder({ phone: ownPhone, status: 'canceled' }) && !isHiddenOrder({ phone: ownPhone, status: 'scheduled' }) && !isHiddenOrder({ phone: '3175550123', status: 'canceled' }))
})
