// CRM <-> Workiz link against a real PostgreSQL engine and an in-memory Workiz. All people and phones are made up.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

registerHooks({ resolve(specifier, context, next) {
  if (/^\.{1,2}\//.test(specifier) && context.parentURL?.endsWith('.ts')) {
    const url = new URL(`${specifier}.ts`, context.parentURL)
    if (existsSync(fileURLToPath(url))) return next(url.href, context)
  }
  return next(specifier, context)
} })
const workiz = await import('../worker/workizSync.ts')
const { bookingNotificationSchema } = await import('../worker/bookingNotificationSchema.ts')
const now = () => new Date('2026-12-27T19:00:00Z')

async function database() {
  let sql
  if (process.env.WORKIZ_TEST_PSQL) { // local runs without node_modules: any empty PostgreSQL database
    const schema = `workiz_${process.pid}_${Math.random().toString(36).slice(2, 8)}`
    const quote = value => value === null || value === undefined ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`
    const run = text => execFileSync('psql', [process.env.WORKIZ_TEST_PSQL, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'],
      { input: `set search_path=${schema};set client_min_messages=warning;\n${text}`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
    run(`create schema ${schema};`)
    sql = { async query(text, values = []) {
      const filled = text.replace(/\$(\d+)/g, (_, index) => quote(values[index - 1]))
      if (/^\s*create/i.test(text) || (!/^\s*select/i.test(text) && !/returning/i.test(text))) { run(`${filled};`); return [] }
      const main = [...filled.matchAll(/\)\s*\n\s*(?=insert into|update )/g)].pop() // data-modifying CTEs have to stay at the top level
      if (/^\s*with/i.test(text)) return JSON.parse(run(`${filled.slice(0, main.index + 1)}, r as (${filled.slice(main.index + 1)}) select coalesce(json_agg(r),'[]') from r;`).trim())
      const out = run(/^\s*select/i.test(text) ? `select coalesce(json_agg(r),'[]') from (${filled}) r;` : `with r as (${filled}) select coalesce(json_agg(r),'[]') from r;`)
      return JSON.parse(out.trim())
    } }
  } else {
    const { PGlite } = await import('@electric-sql/pglite')
    const db = new PGlite()
    sql = { query: async (text, values = []) => (await db.query(text, values)).rows }
  }
  // The columns, limits and booking-notification trigger of the working CRM.
  await sql.query(`create table jobs(id text primary key, customer text not null, phone text not null, email text, address text not null, appliance text not null,
    issue text not null default '', service_date date not null, service_window text not null,
    status text not null check(status in('new','scheduled','in_progress','complete','canceled')), details text, job_text text,
    invoice numeric(10,2) not null default 0, paid boolean not null default false, lat double precision, lng double precision, created_at timestamptz not null default now(),
    finance_items jsonb not null default '[]', payments jsonb not null default '[]', model_photo_attachments jsonb not null default '[]', created_by_user_id text,
    booking_source text check(booking_source is null or booking_source in('google_maps','google','website')))`)
  for (const text of bookingNotificationSchema) await sql.query(text)
  await sql.query(`create table availability_blocks(id text primary key, blocked_date date not null, service_window text, all_day boolean not null default false,
    reason text, created_by_user_id text, created_at timestamptz not null default now(), unique(blocked_date, service_window, all_day))`)
  return sql
}
async function order(sql, id, over = {}) {
  const value = { customer: 'Test Person', phone: '+13175550101', email: null, address: '10 Sample St, Carmel, IN 46032, USA', appliance: 'Dryer repair',
    issue: 'No heat', date: '2026-12-29', window: '9:00 AM - 11:00 AM', status: 'scheduled', ...over }
  await sql.query('insert into jobs(id,customer,phone,email,address,appliance,issue,service_date,service_window,status) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [id, value.customer, value.phone, value.email, value.address, value.appliance, value.issue, value.date, value.window, value.status])
}
function fakeWorkiz(jobs = [], timeOff = []) {
  const state = { jobs, timeOff, calls: [], fail: null, next: 1 }
  state.api = { async call(method, path, body) {
    state.calls.push({ method, path, body })
    const refuse = state.fail?.(method, path, body)
    if (refuse) throw refuse
    const url = new URL(path, 'https://workiz.test')
    const id = decodeURIComponent(url.pathname.split('/')[3] ?? '')
    const page = data => ({ data, hasMore: false })
    if (method === 'GET' && url.pathname === '/v2/jobs') {
      const [from, to] = url.searchParams.get('date').split('_')
      const open = url.searchParams.get('isOpen') === 'true'
      return page(state.jobs.filter(job => (job.status !== 'Canceled' && job.status !== 'Done') === open && job.date.slice(0, 10) >= from && job.date.slice(0, 10) <= to).map(job => ({ ...job })))
    }
    if (method === 'GET' && url.pathname.startsWith('/v2/jobs/')) {
      const job = state.jobs.find(item => item.id === id)
      if (!job) throw new workiz.WorkizError(404)
      return { ...job }
    }
    if (method === 'GET' && url.pathname === '/v2/timeoff') return page([...state.timeOff])
    if (method === 'GET' && url.pathname === '/v2/jobtypes') return page([{ id: 'JT-1', name: 'Washer repair' }, { id: 'JT-2', name: 'Dryer Repair' }])
    if (method === 'GET' && url.pathname === '/v2/users') return page([{ id: 'USR-1', name: 'Tech' }])
    if (method === 'POST' && url.pathname === '/v2/jobs') { const job = { id: `JOB-${state.next++}`, status: 'Submitted', team: [], ...body }; state.jobs.push(job); return { id: job.id } }
    if (method === 'POST' && url.pathname.endsWith('/team')) { state.jobs.find(job => job.id === id).team.push({ id: body.technitionId }); return {} }
    if (method === 'PUT') { Object.assign(state.jobs.find(job => job.id === id), body); return {} }
    if (method === 'POST' && url.pathname === '/v2/timeoff') { const item = { id: `TO-${state.next++}`, ...body }; state.timeOff.push(item); return item }
    if (method === 'DELETE') { state.timeOff = state.timeOff.filter(item => item.id !== id); return null }
    throw new Error(`Unexpected ${method} ${path}`)
  } }
  state.writes = () => state.calls.filter(call => call.method !== 'GET')
  return state
}
const online = (id, date, start, end, over = {}) => ({ id, status: 'Submitted', date: `${date} ${start}:00`, endDate: `${date} ${end}:00`, isScheduled: true, team: [{ id: 'USR-1' }],
  clientInfo: { primaryPhone: '3175550999', addressDetails: { country: 'United States', state: 'Indiana' } }, ...over })
const blocks = sql => sql.query("select left(blocked_date::text,10) as date, service_window as window from availability_blocks where id like 'workiz:%' order by blocked_date, id")
async function live(sql, state, mode = 'live') {
  await workiz.setWorkizMode(sql, mode)
  const alerts = []
  const run = () => workiz.syncWorkiz(sql, { api: state.api, now, alert: async (subject, text) => { alerts.push({ subject, text }) } })
  return { run, alerts }
}
const retryNow = sql => sql.query("update workiz_links set next_attempt_at=now()-interval '1 minute'")

test('a new CRM order is copied once, with the right time, type, address and technician', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state)
  await order(sql, 'J-1', { customer: 'Mary Ann Sample', email: 'mary@example.com' })
  assert.equal((await run()).created, 1)
  const [job] = state.jobs
  assert.equal(job.date, '2026-12-29 09:00:00'); assert.equal(job.endDate, '2026-12-29 11:00:00')
  assert.equal(job.jobTypeId, 'JT-2')
  assert.deepEqual(job.clientInfo, { firstName: 'Mary', lastName: 'Ann Sample', primaryPhone: '3175550101', email: 'mary@example.com',
    addressDetails: { country: 'US', state: 'IN', city: 'Carmel', zipCode: '46032', address: '10 Sample St' } })
  assert.deepEqual(job.team, [{ id: 'USR-1' }])
  assert.match(job.description, /No heat\n\nCRM order J-1$/)
  await run(); await run()
  assert.equal(state.jobs.length, 1)
  assert.deepEqual(await blocks(sql), [], 'its own copy never blocks the order')
})

test('an order already copied by hand is recognised by phone and time, not copied again', async () => {
  const sql = await database(); const state = fakeWorkiz([online('JOB-H', '2026-12-29', '09:00', '11:00', { clientInfo: { primaryPhone: '(317) 555-0101' } })])
  const { run } = await live(sql, state)
  await order(sql, 'J-1')
  assert.equal((await run()).matched, 1)
  assert.equal(state.writes().length, 0)
})

const crmOrders = sql => sql.query(`select id, customer, phone, email, address, appliance, issue, details, left(service_date::text,10) as date, service_window as window, status,
  booking_source, lat from jobs order by service_date, service_window`)
const clientMessages = async sql => Number((await sql.query('select count(*)::int as n from booking_notification_outbox'))[0].n) + Number((await sql.query('select count(*)::int as n from booking_notification_subscriptions'))[0].n)
const settled = sql => sql.query("update workiz_links set updated_at=now()-interval '5 minutes'")
const booked = (id, date, start, end, over = {}) => online(id, date, start, end, { serialId: 1300, jobType: { id: 'JT-2', name: 'Dryer Repair' }, description: 'Burning smell',
  clientInfo: { firstName: 'Olive', lastName: 'Sample', email: 'olive@example.com', primaryPhone: '3175550900',
    addressDetails: { country: 'US', state: 'Indiana', city: 'Fishers', zipCode: '46038', address: '20 Sample Ave', unit: '4', latitude: 39.95, longitude: -86.01 } }, ...over })

test('a Workiz booking becomes one CRM order with the client, problem and time, and is not copied back', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-A', '2026-12-30', '13:00', '15:00')]); const { run, alerts } = await live(sql, state)
  assert.equal((await run()).imported, 1)
  const [saved] = await crmOrders(sql)
  assert.match(saved.id, /^J-[0-9A-Z]+-[0-9A-F]{4}$/)
  assert.deepEqual({ ...saved, id: '' }, { id: '', customer: 'Olive Sample', phone: '+13175550900', email: 'olive@example.com', address: '20 Sample Ave, Unit 4, Fishers, IN 46038',
    appliance: 'Dryer repair', issue: 'Burning smell', details: 'From Workiz, job 1300', date: '2026-12-30', window: '1:00 PM - 3:00 PM', status: 'scheduled', booking_source: null, lat: 39.95 })
  await run(); await settled(sql); await run()
  assert.equal((await crmOrders(sql)).length, 1); assert.equal(state.jobs.length, 1)
  assert.deepEqual(state.writes(), [], 'nothing goes back to Workiz')
  assert.deepEqual(await blocks(sql), [], 'the order itself holds the time')
  assert.equal(await clientMessages(sql), 0); assert.equal(alerts.length, 0)
})

test('an order that came from Workiz follows a new time and a cancellation there, without a message to the client', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-A', '2026-12-30', '13:00', '15:00')]); const { run } = await live(sql, state)
  await run()
  Object.assign(state.jobs[0], { date: '2026-12-31 09:00:00', endDate: '2026-12-31 11:00:00' })
  assert.equal((await run()).followed, 0, 'a fresh write gets two quiet minutes')
  await settled(sql)
  assert.equal((await run()).followed, 1)
  assert.deepEqual((await crmOrders(sql)).map(item => [item.date, item.window]), [['2026-12-31', '9:00 AM - 11:00 AM']])
  await settled(sql); state.jobs[0].date = '2027-04-01 09:00:00'; state.jobs[0].endDate = '2027-04-01 11:00:00'
  await run(); assert.equal((await crmOrders(sql))[0].date, '2027-04-01', 'also when it moves beyond the usual range')
  await settled(sql); state.jobs[0].status = 'Canceled'
  await run()
  assert.equal((await crmOrders(sql))[0].status, 'canceled')
  await settled(sql); await run()
  assert.deepEqual(state.writes(), []); assert.deepEqual(await blocks(sql), []); assert.equal(await clientMessages(sql), 0)
})

test('a change made in the CRM wins and goes to Workiz; finished or paid orders are not touched', async () => {
  const sql = await database()
  const state = fakeWorkiz([booked('JOB-A', '2026-12-30', '13:00', '15:00'), booked('JOB-B', '2026-12-31', '09:00', '11:00', { clientInfo: { firstName: 'Paid', lastName: 'Sample', primaryPhone: '3175550901' } }),
    booked('JOB-C', '2027-01-04', '09:00', '11:00', { clientInfo: { firstName: 'Done', lastName: 'Sample', primaryPhone: '3175550902' } })])
  const { run } = await live(sql, state)
  assert.equal((await run()).imported, 3)
  await settled(sql)
  await sql.query("update jobs set service_window='3:00 PM - 5:00 PM' where customer='Olive Sample'")
  await sql.query("update jobs set payments='[{\"amount\":50,\"status\":\"succeeded\"}]' where customer='Paid Sample'")
  state.jobs[1].status = 'Canceled'; state.jobs[2].status = 'Done'
  await run()
  assert.equal(state.jobs[0].date, '2026-12-30 15:00:00'); assert.equal(state.jobs[0].endDate, '2026-12-30 17:00:00')
  assert.deepEqual((await crmOrders(sql)).map(item => [item.customer, item.window, item.status]),
    [['Olive Sample', '3:00 PM - 5:00 PM', 'scheduled'], ['Paid Sample', '9:00 AM - 11:00 AM', 'scheduled'], ['Done Sample', '9:00 AM - 11:00 AM', 'scheduled']])
  await sql.query("update jobs set status='canceled' where customer='Olive Sample'")
  await run(); assert.equal(state.jobs[0].status, 'Canceled')
})

test('a visit that is already in the CRM is never added a second time', async () => {
  const sql = await database()
  const state = fakeWorkiz([
    booked('JOB-SAME', '2026-12-29', '09:00', '11:00', { clientInfo: { primaryPhone: '(317) 555-0101' } }),
    booked('JOB-NAME', '2026-12-30', '09:30', '10:30', { clientInfo: { firstName: 'Name', lastName: 'Only', primaryPhone: '3175550777' } }),
    booked('JOB-FINISHED', '2026-12-27', '13:00', '15:00', { clientInfo: { primaryPhone: '3175550103' } }),
    booked('JOB-MARKED', '2026-12-31', '09:00', '11:00', { description: 'x\n\nCRM order J-GONE' }),
    booked('JOB-UNSET', '2026-12-31', '13:00', '15:00', { isScheduled: false })])
  const { run, alerts } = await live(sql, state)
  await order(sql, 'J-1'); await order(sql, 'J-2', { customer: 'name only', phone: '3175550102', date: '2026-12-30' })
  await order(sql, 'J-3', { phone: '3175550103', date: '2026-12-27', window: '1:00 PM - 3:00 PM', status: 'complete' })
  const first = await run(); await run()
  assert.equal(first.matched, 2); assert.equal(first.imported, 0); assert.equal(first.created, 0)
  assert.equal((await crmOrders(sql)).length, 3); assert.equal(state.jobs.length, 5); assert.equal(alerts.length, 0)
})

test('the same client on the same day at another time is left to the owner, told once, and both times stay taken', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-A', '2026-12-29', '13:00', '15:00', { clientInfo: { firstName: 'Test', lastName: 'Person', primaryPhone: '3175550101' } })])
  const { run, alerts } = await live(sql, state)
  await order(sql, 'J-1')
  state.fail = (method, path) => method === 'GET' && path.startsWith('/v2/timeoff') ? new workiz.WorkizError(500) : null
  await assert.rejects(run()); state.fail = null // the first run breaks off after the order was copied out
  await run(); await run()
  assert.equal((await crmOrders(sql)).length, 1); assert.equal(state.jobs.length, 2, 'the CRM order still reaches Workiz')
  assert.equal(alerts.length, 1); assert.match(alerts[0].text, /Test Person is in Workiz on 2026-12-29, 1:00 PM - 3:00 PM/)
  assert.deepEqual(await blocks(sql), [{ date: '2026-12-29', window: '1:00 PM - 3:00 PM' }])
  await sql.query("update jobs set status='canceled' where id='J-1'")
  assert.equal((await run()).imported, 1, 'once the wrong one is canceled the other is carried over')
  assert.deepEqual(state.jobs.map(job => job.status), ['Submitted', 'Canceled'])
})

test('a second visit booked in Workiz later the same day is a visit of its own', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state)
  await order(sql, 'J-1'); await run()
  state.jobs.push(booked('JOB-B', '2026-12-29', '15:00', '17:00', { clientInfo: { primaryPhone: '3175550101', firstName: 'Test', lastName: 'Person' } }))
  assert.equal((await run()).imported, 1); assert.equal((await crmOrders(sql)).length, 2)
})

test('little information, no end time or an all-day job still becomes an order; at most five per run', async () => {
  const sql = await database()
  const state = fakeWorkiz([{ id: 'JOB-BARE', status: 'Submitted', date: '2026-12-30 13:00:00', endDate: null, clientInfo: null, team: [] },
    booked('JOB-DAY', '2026-12-31', '00:00', '00:00', { isAllDay: true }),
    ...[1, 2, 3, 4].map(i => booked(`JOB-${i}0`, `2027-01-0${i + 3}`, '09:00', '11:00', { clientInfo: { firstName: `Client${i}`, primaryPhone: `317555030${i}` } }))])
  const { run } = await live(sql, state)
  const first = await run()
  assert.equal(first.imported, 5); assert.equal(first.pendingImport.length, 1); assert.equal((await run()).imported, 1)
  const saved = await crmOrders(sql)
  assert.deepEqual([saved[0].customer, saved[0].phone, saved[0].address, saved[0].appliance, saved[0].window], ['Workiz client', '', '', 'Appliance repair', '1:00 PM - 3:00 PM'])
  assert.equal(saved[1].window, '9:00 AM - 5:00 PM')
  assert.ok((await blocks(sql)).some(block => block.window === '3:00 PM - 11:59 PM'), 'an unknown end keeps the rest of the day closed')
  assert.equal(state.writes().length, 0)
})

test('an imported order deleted in the CRM is not brought back, and its Workiz job is left alone', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-A', '2026-12-30', '13:00', '15:00')]); const { run } = await live(sql, state)
  await run(); await sql.query('delete from jobs'); await run()
  assert.equal((await crmOrders(sql)).length, 0); assert.equal(state.jobs[0].status, 'Submitted')
  assert.deepEqual(await blocks(sql), [{ date: '2026-12-30', window: '1:00 PM - 3:00 PM' }])
})

test('Workiz names of appliances become the CRM ones', () => {
  const name = (jobType, name, description) => workiz.applianceName({ id: 'x', jobType: jobType && { name: jobType }, name, description })
  assert.equal(name('Dishwasher'), 'Dishwasher repair'); assert.equal(name('Washing Machine'), 'Washer repair')
  assert.equal(name('Repair', 'LG fridge'), 'Refrigerator repair'); assert.equal(name('Service', '', 'gas range does not light'), 'Oven repair')
  assert.equal(name('Refrigirator repair'), 'Refrigerator repair', 'spelled this way in the account')
  const types = ['Dryer repair', 'Washer repair', 'Dishwasher repair', 'Oven repair', 'Refrigirator repair'].map((name, index) => ({ id: `JT-${index}`, name }))
  assert.deepEqual(['Refrigerator repair', 'Washer repair', 'Dishwasher repair', 'Dryer repair + Washer repair', 'Ice maker repair', 'Something else'].map(item => workiz.chooseJobType(types, item)),
    ['JT-4', 'JT-1', 'JT-2', 'JT-0', 'JT-4', 'JT-0'])
  assert.equal(name('Garbage disposal'), 'Garbage disposal'); assert.equal(name(), 'Appliance repair')
})

test('a new time or a cancellation in the CRM follows to Workiz', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state)
  await order(sql, 'J-1'); await run()
  await sql.query("update jobs set service_date='2026-12-30', service_window='1:00 PM - 3:00 PM' where id='J-1'")
  await run()
  assert.equal(state.jobs[0].date, '2026-12-30 13:00:00'); assert.deepEqual(await blocks(sql), [])
  await sql.query("update jobs set status='canceled' where id='J-1'")
  await run()
  assert.equal(state.jobs[0].status, 'Canceled')
  await sql.query("update jobs set status='scheduled' where id='J-1'")
  await run()
  assert.equal(state.jobs[0].status, 'Submitted'); assert.equal(state.jobs.length, 1)
})

test('visits copied by hand before the link follow a move, several moves and a cancellation made in the CRM', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-H', '2026-12-29', '09:00', '11:00', { clientInfo: { firstName: 'Test', lastName: 'Person', primaryPhone: '3175550101' } })])
  const { run, alerts } = await live(sql, state)
  await order(sql, 'J-1'); assert.equal((await run()).matched, 1)
  const move = async (date, window) => { await sql.query('update jobs set service_date=$1, service_window=$2 where id=$3', [date, window, 'J-1']); return run() }
  assert.equal((await move('2026-12-30', '1:00 PM - 3:00 PM')).moved, 1)
  assert.deepEqual([state.jobs[0].date, state.jobs[0].endDate], ['2026-12-30 13:00:00', '2026-12-30 15:00:00'])
  await move('2026-12-30', '3:00 PM - 5:00 PM'); await move('2027-01-05', '9:00 AM - 11:00 AM')
  assert.deepEqual([state.jobs[0].date, state.jobs[0].endDate], ['2027-01-05 09:00:00', '2027-01-05 11:00:00'])
  assert.equal(state.jobs.length, 1); assert.deepEqual(await blocks(sql), [], 'the old time is free again'); assert.equal(alerts.length, 0)
  await settled(sql); await run()
  assert.equal((await crmOrders(sql))[0].date, '2027-01-05', 'nothing moves it back')
  await sql.query("update jobs set status='canceled' where id='J-1'"); await run()
  assert.equal(state.jobs[0].status, 'Canceled')
})

test('completing an order changes nothing; deleting it cancels only the copy made by the link', async () => {
  const sql = await database(); const state = fakeWorkiz([online('JOB-H', '2026-12-30', '09:00', '11:00', { clientInfo: { primaryPhone: '3175550102' } })])
  const { run } = await live(sql, state)
  await order(sql, 'J-1'); await order(sql, 'J-2', { phone: '3175550102', date: '2026-12-30' }); await order(sql, 'J-3', { phone: '3175550103', date: '2026-12-31' })
  await run()
  await sql.query("update jobs set status='complete' where id='J-3'")
  await sql.query("delete from jobs where id in('J-1','J-2')")
  await run()
  const status = marker => state.jobs.find(job => job.description?.includes(marker)).status
  assert.equal(status('J-1'), 'Canceled'); assert.equal(status('J-3'), 'Submitted')
  assert.equal(state.jobs[0].status, 'Submitted', 'a job that existed in Workiz first is left alone')
  assert.ok((await blocks(sql)).some(block => block.date === '2026-12-30'), 'and still holds its time')
})

test('a lost answer never makes a second copy', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state)
  await order(sql, 'J-1')
  const { call } = state.api
  state.api.call = async (...args) => { const result = await call(...args); if (args[0] === 'POST' && args[1] === '/v2/jobs') throw new Error('timeout'); return result }
  assert.equal((await run()).failed, 1)
  state.api.call = call
  assert.equal((await run()).matched, 1)
  assert.equal(state.jobs.length, 1)
})

test('a refused order alerts once, keeps retrying slowly, and does not hold up others', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run, alerts } = await live(sql, state)
  await order(sql, 'J-BAD', { address: '10 Sample St, Carmel, IN' }); await order(sql, 'J-OK', { phone: '3175550102', date: '2026-12-30' })
  const first = await run()
  assert.equal(first.created, 1); assert.equal(first.failed, 1)
  assert.equal(alerts.length, 1); assert.match(alerts[0].text, /J-BAD.*2026-12-29/); assert.match(alerts[0].text, /no ZIP/)
  assert.equal((await run()).waiting, 1)
  await retryNow(sql); await run()
  assert.equal(alerts.length, 1)
  await sql.query("update jobs set address='10 Sample St, Carmel, IN 46032' where id='J-BAD'")
  await retryNow(sql); await run()
  assert.equal(state.jobs.length, 2)
})

test('a technician step that fails is finished later without a second job', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state)
  await order(sql, 'J-1')
  state.fail = (method, path) => path.endsWith('/team') ? new workiz.WorkizError(500) : null
  await run(); state.fail = null; await retryNow(sql); await run()
  assert.equal(state.jobs.length, 1); assert.deepEqual(state.jobs[0].team, [{ id: 'USR-1' }])
})

test('when Workiz is down or the key is wrong, taken time stays taken and the owner hears about it once', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-A', '2026-12-31', '13:00', '15:00')], [{ id: 'TO-Z', startDate: '2026-12-30 13:00:00', endDate: '2026-12-30 15:00:00', status: 'approved', details: 'Dentist' }]); const { run, alerts } = await live(sql, state)
  await run()
  state.fail = () => new workiz.WorkizError(401)
  await assert.rejects(run(), /workiz_http_401/)
  assert.equal((await blocks(sql)).length, 1); assert.equal((await crmOrders(sql))[0].status, 'scheduled'); assert.equal(alerts.length, 0)
  await sql.query("update workiz_sync_settings set failing_since=now()-interval '40 minutes'")
  await assert.rejects(run()); await assert.rejects(run())
  assert.equal(alerts.length, 1)
  state.fail = null; await run()
  assert.equal((await workiz.workizStatus(sql)).last_error, null)
})

test('an unfinished list never frees time', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-A', '2026-12-31', '13:00', '15:00')], [{ id: 'TO-Z', startDate: '2026-12-30 13:00:00', endDate: '2026-12-30 15:00:00', status: 'approved', details: 'Dentist' }]); const { run } = await live(sql, state)
  await run(); await settled(sql)
  const { call } = state.api
  state.api.call = async (...args) => args[1].startsWith('/v2/jobs?') ? { data: [], hasMore: true } : call(...args)
  await assert.rejects(run()); assert.equal((await blocks(sql)).length, 1); assert.equal((await crmOrders(sql))[0].status, 'scheduled')
})

test('time off goes both ways without echoing back', async () => {
  const sql = await database()
  const state = fakeWorkiz([], [{ id: 'TO-A', startDate: '2027-01-01 00:00:00', endDate: '2027-01-02 23:59:00', status: 'approved', isAllDay: true, details: 'Holiday' },
    { id: 'TO-B', startDate: '2027-01-05 09:00:00', endDate: '2027-01-05 11:00:00', status: 'declined' }])
  const { run } = await live(sql, state)
  await sql.query("insert into availability_blocks(id,blocked_date,service_window,all_day) values('b1','2026-12-28','1:00 PM - 3:00 PM',false),('b2','2026-12-28','3:00 PM - 5:00 PM',false),('b3','2027-01-01',null,true)")
  assert.equal((await run()).timeOffAdded, 2, 'Jan 1 is already closed in Workiz')
  assert.deepEqual(state.timeOff.filter(item => item.details?.startsWith('CRM')).map(item => [item.startDate, item.endDate, item.status, item.techId]),
    [['2026-12-28 13:00:00', '2026-12-28 15:00:00', 'approved', '-1'], ['2026-12-28 15:00:00', '2026-12-28 17:00:00', 'approved', '-1']])
  assert.deepEqual((await blocks(sql)).map(block => block.date), ['2027-01-01', '2027-01-02'])
  assert.equal((await run()).timeOffAdded, 0)
  await sql.query("delete from availability_blocks where id='b1'")
  assert.equal((await run()).timeOffRemoved, 1)
  assert.ok(state.timeOff.some(item => item.id === 'TO-A'), "his own Workiz time off is never deleted")
})

test('observe mode only reads; off removes the link\'s blocks and never copies', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-A', '2026-12-31', '13:00', '15:00'), booked('JOB-B', '2026-12-29', '13:00', '15:00', { clientInfo: { primaryPhone: '3175550101' } })], [{ id: 'TO-Z', startDate: '2026-12-30 13:00:00', endDate: '2026-12-30 15:00:00', status: 'approved', details: 'Dentist' }]); const { run, alerts } = await live(sql, state, 'observe')
  await order(sql, 'J-1')
  await sql.query("insert into availability_blocks(id,blocked_date,service_window) values('mine','2026-12-28','1:00 PM - 3:00 PM')")
  const result = await run()
  assert.deepEqual(result.pending, ['J-1']); assert.deepEqual(result.pendingImport, ['JOB-A']); assert.deepEqual(result.unclear, ['JOB-B']); assert.equal(alerts.length, 0)
  assert.equal((await crmOrders(sql)).length, 1); assert.equal(result.blocks, 3); assert.equal(result.timeOffPending, 1)
  assert.equal(state.writes().length, 0); assert.equal((await blocks(sql)).length, 0)
  await workiz.setWorkizMode(sql, 'live'); await run(); assert.equal((await blocks(sql)).length, 2); assert.equal((await crmOrders(sql)).length, 2); assert.equal(alerts.length, 1)
  await workiz.setWorkizMode(sql, 'off')
  assert.equal((await blocks(sql)).length, 0); assert.equal((await sql.query("select id from availability_blocks where id='mine'")).length, 1)
  const before = state.calls.length
  assert.equal((await run()).skipped, true); assert.equal(state.calls.length, before)
})

test('two runs at once: the second one steps aside', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state)
  await sql.query("update workiz_sync_settings set lease_until=now()+interval '1 minute'")
  assert.equal((await run()).skipped, true)
  await sql.query("update workiz_sync_settings set lease_until=now()-interval '1 minute'")
  assert.equal((await run()).skipped, false)
})

test('at most three orders per run, the rest follow', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state)
  for (let i = 1; i <= 5; i++) await order(sql, `J-${i}`, { phone: `317555020${i}`, date: `2026-12-${26 + i + (i === 1 ? 1 : 0)}` })
  assert.equal((await run()).created, 3); assert.equal((await run()).created, 2); assert.equal(state.jobs.length, 5)
})

test('addresses the CRM really stores', () => {
  const parts = value => Object.values(workiz.parseAddress(value))
  assert.deepEqual(parts('10 Sample St, Carmel, IN 46032, USA'), ['10 Sample St', 'Carmel', '46032'])
  assert.deepEqual(parts('10 Sample St, 46077'), ['10 Sample St', 'Zionsville', '46077'])
  assert.deepEqual(parts('10 Sample St Zionsville Indiana 46077'), ['10 Sample St', 'Zionsville', '46077'])
  assert.deepEqual(parts('10 Sample St, Apt 4, Fishers, IN 46038-1234'), ['10 Sample St, Apt 4', 'Fishers', '46038'])
  assert.deepEqual(parts('10 Sample St, Apt 4, 46038'), ['10 Sample St, Apt 4', 'Fishers', '46038'])
  assert.throws(() => workiz.parseAddress('10 Sample St, Carmel'), /workiz_http_422/)
})

test('time: account-local text, UTC text, partial overlap and unknown end', () => {
  assert.deepEqual(workiz.workizTime('2026-12-28T18:00:00.000Z'), { date: '2026-12-28', minutes: 780 })
  assert.deepEqual(workiz.workizTime('2026-12-28 13:00:00'), { date: '2026-12-28', minutes: 780 })
  assert.deepEqual(workiz.workizBlocks([online('A', '2026-12-29', '10:00', '13:00')], [{ date: '2026-12-29', window: '9:00 AM - 11:00 AM', status: 'scheduled' }]),
    [{ date: '2026-12-29', window: '11:00 AM - 1:00 PM' }])
  assert.deepEqual(workiz.workizBlocks([online('A', '2026-12-29', '15:00', '15:00')], []), [{ date: '2026-12-29', window: '3:00 PM - 11:59 PM' }])
})

test('which requests start a sync', () => {
  assert.equal(workiz.workizTrigger('POST', '/api/public/bookings'), 'change')
  assert.equal(workiz.workizTrigger('PATCH', '/api/jobs/J-1'), 'change')
  assert.equal(workiz.workizTrigger('POST', '/api/receptionist/providers/retell/tools/createBooking'), 'change')
  assert.equal(workiz.workizTrigger('GET', '/api/public/booking/availability'), 'refresh')
  assert.equal(workiz.workizTrigger('POST', '/mcp'), 'refresh') // the order itself syncs from its own notice
  assert.equal(workiz.workizTrigger('GET', '/api/jobs'), null)
  const waits = []
  workiz.queueWorkizSync(new Request('https://crm.test/api/jobs', { method: 'POST' }), {}, { waitUntil: promise => waits.push(promise) }, () => assert.fail('no key, no database'))
  assert.equal(waits.length, 0)
})

// ---------- opening a closed order again ----------
const { stripTypeScriptTypes } = await import('node:module')
const { readFileSync } = await import('node:fs')
const windowsLib = await import('../shared/serviceWindows.ts')
/** The working check of the CRM itself, cut out of worker/index.ts. */
function reopenCheck(sql) {
  const source = readFileSync(new URL('../worker/index.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const cut = name => source.match(new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?^}$`, 'm'))[0]
  const code = stripTypeScriptTypes(['getBookedBookingWindows', 'requireAvailableBookingWindow'].map(cut).join('\n'))
  class ApiHttpError extends Error {}
  const make = new Function('parseServiceWindows', 'serviceWindowsOverlap', 'normalizeServiceWindowValue', 'bookingWindows', 'ApiHttpError', `${code}\nreturn requireAvailableBookingWindow`)
  const check = make(windowsLib.parseServiceWindows, windowsLib.serviceWindowsOverlap, value => String(value ?? ''),
    () => ['9:00 AM - 11:00 AM', '11:00 AM - 1:00 PM', '1:00 PM - 3:00 PM', '3:00 PM - 5:00 PM'], ApiHttpError)
  return (date, window, id = '') => check({ query: (text, values) => sql.query(text.replace('select distinct service_window', 'select service_window'), values) }, date, window, id).then(() => 'free', () => 'taken')
}
const nine = '9:00 AM - 11:00 AM', eleven = '11:00 AM - 1:00 PM'
const close = (sql, id, status = 'complete') => sql.query('update jobs set status=$2 where id=$1', [id, status])

test('a closed order can be opened again at its own time, also next to another closed order', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state); const check = reopenCheck(sql)
  await order(sql, 'J-1'); await order(sql, 'J-2', { phone: '+13175550102', window: eleven })
  await run(); await close(sql, 'J-1'); await close(sql, 'J-2'); await run()
  assert.equal((await blocks(sql)).length, 2)
  assert.equal(await check('2026-12-29', eleven, 'J-2'), 'free'); assert.equal(await check('2026-12-29', nine, 'J-1'), 'free')
  await close(sql, 'J-2', 'scheduled'); await run()
  assert.deepEqual(await blocks(sql), [{ date: '2026-12-29', window: nine }], 'the row goes away with the reopened order')
  assert.equal(state.jobs.length, 2); assert.equal(state.jobs[1].status, 'Submitted'); assert.equal(state.jobs[1].date, '2026-12-29 11:00:00')
})
test('the time of a closed future order stays taken for everybody else', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state); const check = reopenCheck(sql)
  await order(sql, 'J-1'); await order(sql, 'J-2', { phone: '+13175550102', window: eleven })
  await run(); await close(sql, 'J-1'); await run()
  assert.equal(await check('2026-12-29', nine), 'taken', 'a new booking')
  assert.equal(await check('2026-12-29', nine, 'J-2'), 'taken', 'another order moved there')
  assert.equal(await check('2026-12-29', nine, 'J-'), 'taken', 'a part of an id is not the order')
})
test('a closed order is refused when another client has its time, in the CRM or only in Workiz', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state); const check = reopenCheck(sql)
  await order(sql, 'J-1'); await order(sql, 'J-2', { phone: '+13175550102', window: eleven })
  await run(); await close(sql, 'J-1'); await close(sql, 'J-2'); await run()
  await order(sql, 'J-9', { phone: '+13175550109' })
  assert.equal(await check('2026-12-29', nine, 'J-1'), 'taken')
  // The same hours exactly, then a part of them: the visit marked as copied stays out of the CRM and holds its time.
  state.jobs.push(online('JOB-X', '2026-12-29', '11:00', '13:00', { description: 'x\n\nCRM order J-GONE' })); await run()
  assert.equal(await check('2026-12-29', eleven, 'J-2'), 'taken')
  Object.assign(state.jobs.find(job => job.id === 'JOB-X'), { date: '2026-12-29 12:00:00' }); await run()
  assert.equal(await check('2026-12-29', eleven, 'J-2'), 'taken')
  state.jobs = state.jobs.filter(job => job.id !== 'JOB-X'); await run()
  assert.equal(await check('2026-12-29', eleven, 'J-2'), 'free')
})
test('time off still stops a closed order, whoever entered it', async () => {
  const sql = await database(); const state = fakeWorkiz([], [{ id: 'TO-A', startDate: '2026-12-29 09:00:00', endDate: '2026-12-29 11:00:00', status: 'approved' }])
  const { run } = await live(sql, state); const check = reopenCheck(sql)
  await order(sql, 'J-1'); await order(sql, 'J-2', { phone: '+13175550102', window: eleven })
  await run(); await close(sql, 'J-1'); await close(sql, 'J-2'); await run()
  assert.equal(await check('2026-12-29', nine, 'J-1'), 'taken')
  await sql.query("insert into availability_blocks(id,blocked_date,all_day) values('own','2026-12-29',true)")
  assert.equal(await check('2026-12-29', eleven, 'J-2'), 'taken')
})
test('a canceled order leaves no row and can be opened again', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state); const check = reopenCheck(sql)
  await order(sql, 'J-1'); await run(); await close(sql, 'J-1', 'canceled'); await run()
  assert.deepEqual(await blocks(sql), []); assert.equal(await check('2026-12-29', nine, 'J-1'), 'free')
  await close(sql, 'J-1', 'scheduled'); await run()
  assert.equal(state.jobs.length, 1); assert.equal(state.jobs[0].status, 'Submitted')
})
test('after the visit began a closed order leaves nothing on the schedule', async () => {
  const sql = await database(); const state = fakeWorkiz(); const { run } = await live(sql, state); const check = reopenCheck(sql)
  await order(sql, 'J-1', { date: '2026-12-27', window: '1:00 PM - 3:00 PM' }); await order(sql, 'J-2', { phone: '+13175550102', date: '2026-12-27', window: '3:00 PM - 5:00 PM' }) // it is 2 PM
  await run(); await close(sql, 'J-1'); await close(sql, 'J-2'); await run()
  assert.deepEqual(await blocks(sql), [{ date: '2026-12-27', window: '3:00 PM - 5:00 PM' }])
  assert.equal(await check('2026-12-27', '1:00 PM - 3:00 PM', 'J-1'), 'free')
  assert.equal(state.jobs.length, 2, 'and is not brought back as a new order')
  assert.equal((await crmOrders(sql)).length, 2)
})

async function blockList(sql, phone) {
  await sql.query("create table receptionist_phone_blocks(phone text primary key, blocked boolean not null, reason text not null default '')")
  await sql.query('insert into receptionist_phone_blocks(phone,blocked) values($1,true)', [phone])
}
test('a blocked client who books in Workiz is canceled there, gets no CRM order, holds no time, and the owner is told once', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-B', '2026-12-30', '13:00', '15:00'), booked('JOB-C', '2026-12-31', '09:00', '11:00', { clientInfo: { firstName: 'Nora', primaryPhone: '3175550777' } })])
  const { run, alerts } = await live(sql, state)
  await blockList(sql, '+13175550900')
  const first = await run()
  assert.equal(first.refused, 1); assert.equal(first.imported, 1)
  assert.equal(state.jobs.find(job => job.id === 'JOB-B').status, 'Canceled')
  assert.deepEqual((await crmOrders(sql)).map(item => item.customer), ['Nora'], 'everybody else is booked as before')
  assert.deepEqual(await blocks(sql), [])
  assert.equal((await run()).refused, 0)
  assert.deepEqual(alerts.map(item => item.subject), ['A blocked client booked in Workiz'])
  assert.equal(await clientMessages(sql), 0)
})
test('a blocked client is also known by the email of an earlier order, even on the same day as the canceled visit', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-B', '2026-12-30', '13:00', '15:00', { clientInfo: { firstName: 'Olive', lastName: 'Sample', email: 'Olive@Example.com', primaryPhone: '3175550555' } })])
  await order(sql, 'J-1', { customer: 'Olive Sample', phone: '(317) 555-0900', email: 'olive@example.com', date: '2026-12-30', window: '1:00 PM - 3:00 PM', status: 'canceled' })
  const { run } = await live(sql, state)
  await blockList(sql, '+13175550900')
  assert.equal((await run()).refused, 1)
  assert.equal((await crmOrders(sql)).length, 1)
})
test('observe mode cancels nothing, an unblocked number books again, and a refused cancel keeps the link going', async () => {
  const sql = await database(); const state = fakeWorkiz([booked('JOB-B', '2026-12-30', '13:00', '15:00')])
  await blockList(sql, '+13175550900')
  assert.equal((await (await live(sql, state, 'observe')).run()).refused, 0)
  assert.equal(state.writes().length, 0)
  const { run, alerts } = await live(sql, state)
  state.fail = method => method === 'PUT' ? new workiz.WorkizError(422) : null
  const refused = await run()
  assert.equal(refused.failed, 1); assert.equal(refused.imported, 0); assert.equal(alerts.length, 0)
  assert.equal((await blocks(sql)).length, 1, 'its time stays held')
  state.fail = null
  await sql.query('update receptionist_phone_blocks set blocked=false')
  assert.equal((await run()).imported, 1)
})
test('the block list lookup: phone formats, email, and no list at all', async () => {
  const { isBlockedClient } = await import('../worker/blockedClients.ts')
  const sql = await database()
  assert.equal(await isBlockedClient(sql, ['3175550900']), false, 'a missing list never turns clients away')
  await blockList(sql, '+13175550900')
  await order(sql, 'J-1', { phone: '317-555-0900', email: ' Olive@example.com ' })
  for (const phone of ['(317) 555-0900', '+13175550900', '1 317 555 0900']) assert.equal(await isBlockedClient(sql, [phone]), true)
  assert.equal(await isBlockedClient(sql, ['+13175550901'], 'OLIVE@example.com'), true)
  assert.equal(await isBlockedClient(sql, ['+13175550901'], 'other@example.com'), false)
  assert.equal(await isBlockedClient(sql, []), false)
})
