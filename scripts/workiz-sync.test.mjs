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
      if (!/^\s*select/i.test(text) && !/returning/i.test(text)) { run(`${filled};`); return [] }
      const out = run(/^\s*select/i.test(text) ? `select coalesce(json_agg(r),'[]') from (${filled}) r;` : `with r as (${filled}) select coalesce(json_agg(r),'[]') from r;`)
      return JSON.parse(out.trim())
    } }
  } else {
    const { PGlite } = await import('@electric-sql/pglite')
    const db = new PGlite()
    sql = { query: async (text, values = []) => (await db.query(text, values)).rows }
  }
  await sql.query(`create table jobs(id text primary key, customer text, phone text, email text, address text, appliance text, issue text,
    service_date date, service_window text, status text)`)
  await sql.query(`create table availability_blocks(id text primary key, blocked_date date not null, service_window text, all_day boolean not null default false,
    reason text, created_by_user_id text, created_at timestamptz not null default now(), unique(blocked_date, service_window, all_day))`)
  return sql
}
async function order(sql, id, over = {}) {
  const value = { customer: 'Test Person', phone: '+13175550101', email: null, address: '10 Sample St, Carmel, IN 46032, USA', appliance: 'Dryer repair',
    issue: 'No heat', date: '2026-12-29', window: '9:00 AM - 11:00 AM', status: 'scheduled', ...over }
  await sql.query('insert into jobs values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [id, value.customer, value.phone, value.email, value.address, value.appliance, value.issue, value.date, value.window, value.status])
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
      return page(state.jobs.filter(job => job.status !== 'Canceled' && job.status !== 'Done' && job.date.slice(0, 10) >= from && job.date.slice(0, 10) <= to).map(job => ({ ...job })))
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

test('a Workiz booking takes that time in the CRM and frees it when canceled or moved', async () => {
  const sql = await database(); const state = fakeWorkiz([online('JOB-A', '2026-12-30', '13:00', '15:00')]); const { run } = await live(sql, state)
  await run()
  assert.deepEqual(await blocks(sql), [{ date: '2026-12-30', window: '1:00 PM - 3:00 PM' }])
  Object.assign(state.jobs[0], { date: '2026-12-31 09:00:00', endDate: '2026-12-31 11:00:00' })
  await run()
  assert.deepEqual(await blocks(sql), [{ date: '2026-12-31', window: '9:00 AM - 11:00 AM' }])
  state.jobs[0].status = 'Canceled'
  await run()
  assert.deepEqual(await blocks(sql), [])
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
  const sql = await database(); const state = fakeWorkiz([online('JOB-A', '2026-12-30', '13:00', '15:00')]); const { run, alerts } = await live(sql, state)
  await run()
  state.fail = () => new workiz.WorkizError(401)
  await assert.rejects(run(), /workiz_http_401/)
  assert.equal((await blocks(sql)).length, 1); assert.equal(alerts.length, 0)
  await sql.query("update workiz_sync_settings set failing_since=now()-interval '40 minutes'")
  await assert.rejects(run()); await assert.rejects(run())
  assert.equal(alerts.length, 1)
  state.fail = null; await run()
  assert.equal((await workiz.workizStatus(sql)).last_error, null)
})

test('an unfinished list never frees time', async () => {
  const sql = await database(); const state = fakeWorkiz([online('JOB-A', '2026-12-30', '13:00', '15:00')]); const { run } = await live(sql, state)
  await run()
  const { call } = state.api
  state.api.call = async (...args) => args[1].startsWith('/v2/jobs?') ? { data: [], hasMore: true } : call(...args)
  await assert.rejects(run()); assert.equal((await blocks(sql)).length, 1)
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
  const sql = await database(); const state = fakeWorkiz([online('JOB-A', '2026-12-30', '13:00', '15:00')]); const { run } = await live(sql, state, 'observe')
  await order(sql, 'J-1')
  await sql.query("insert into availability_blocks(id,blocked_date,service_window) values('mine','2026-12-28','1:00 PM - 3:00 PM')")
  const result = await run()
  assert.deepEqual(result.pending, ['J-1']); assert.equal(result.blocks, 1); assert.equal(result.timeOffPending, 1)
  assert.equal(state.writes().length, 0); assert.equal((await blocks(sql)).length, 0)
  await workiz.setWorkizMode(sql, 'live'); await run(); assert.equal((await blocks(sql)).length, 1)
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
  assert.equal(workiz.workizTrigger('GET', '/api/jobs'), null)
  const waits = []
  workiz.queueWorkizSync(new Request('https://crm.test/api/jobs', { method: 'POST' }), {}, { waitUntil: promise => waits.push(promise) }, () => assert.fail('no key, no database'))
  assert.equal(waits.length, 0)
})
