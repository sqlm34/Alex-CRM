// When the five-minute run may leave the database asleep. Real PostgreSQL, the real Workiz link and an in-memory Workiz; everybody is made up.
// node --test scripts/quiet-db.test.mjs   (QUIET_TEST_PSQL=<database> uses a local PostgreSQL instead of the packaged one)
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
const quiet = await import('../worker/quietDb.ts')
const workiz = await import('../worker/workizSync.ts')
const { bookingNotificationSchema } = await import('../worker/bookingNotificationSchema.ts')
const minute = 60000, stateKey = 'system/quiet-db/state.json', changeKey = 'system/quiet-db/change.json'

async function database() {
  let query
  if (process.env.QUIET_TEST_PSQL) {
    const schema = `quiet_${process.pid}_${Math.random().toString(36).slice(2, 8)}`
    const quote = value => value === null || value === undefined ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`
    const run = text => execFileSync('psql', [process.env.QUIET_TEST_PSQL, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'],
      { input: `set search_path=${schema};set client_min_messages=warning;\n${text}`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
    run(`create schema ${schema};`)
    query = async (text, values = []) => {
      const filled = text.replace(/\$(\d+)/g, (_, index) => quote(values[index - 1]))
      if (/^\s*create/i.test(text) || (!/^\s*select/i.test(text) && !/returning/i.test(text))) { run(`${filled};`); return [] }
      const main = [...filled.matchAll(/\)\s*\n\s*(?=insert into|update )/g)].pop()
      if (/^\s*with/i.test(text)) return JSON.parse(run(`${filled.slice(0, main.index + 1)}, r as (${filled.slice(main.index + 1)}) select coalesce(json_agg(r),'[]') from r;`).trim())
      return JSON.parse(run(/^\s*select/i.test(text) ? `select coalesce(json_agg(r),'[]') from (${filled}) r;` : `with r as (${filled}) select coalesce(json_agg(r),'[]') from r;`).trim())
    }
  } else {
    const { PGlite } = await import('@electric-sql/pglite')
    const db = new PGlite()
    query = async (text, values = []) => (await db.query(text, values)).rows
  }
  await query(`create table jobs(id text primary key, customer text not null, phone text not null, email text, address text not null, appliance text not null,
    issue text not null default '', service_date date not null, service_window text not null, status text not null, details text, job_text text,
    invoice numeric(10,2) not null default 0, paid boolean not null default false, lat double precision, lng double precision, created_at timestamptz not null default now(),
    finance_items jsonb not null default '[]', payments jsonb not null default '[]', model_photo_attachments jsonb not null default '[]', created_by_user_id text, booking_source text)`)
  for (const text of bookingNotificationSchema) await query(text)
  await query(`create table availability_blocks(id text primary key, blocked_date date not null, service_window text, all_day boolean not null default false,
    reason text, created_by_user_id text, created_at timestamptz not null default now(), unique(blocked_date, service_window, all_day))`)
  return query
}
const inDays = days => new Date(Date.now() + days * 1440 * minute).toISOString().slice(0, 10)
const visit = (id, over = {}) => ({ id, status: 'Submitted', date: `${inDays(5)} 09:00:00`, endDate: `${inDays(5)} 11:00:00`, isScheduled: true, team: [{ id: 'USR-1' }], jobType: { name: 'Dryer Repair' },
  clientInfo: { firstName: 'Test', lastName: 'Person', primaryPhone: '3175550999', addressDetails: { country: 'US', state: 'IN', city: 'Carmel', zipCode: '46032', address: '10 Sample St' } }, ...over })

/** A CRM with the gate in front of the real link. tick() is one five-minute run; rest(m) lets m minutes pass for the notes. */
async function crm(jobs = []) {
  const query = await database()
  const state = { jobs, off: [], calls: 0, down: false, refuse: false, queries: 0, during: null }
  const api = { async call(method, path, body) {
    state.calls++
    if (state.down) throw new workiz.WorkizError(503)
    const url = new URL(path, 'https://workiz.test')
    const page = data => ({ data, hasMore: false })
    if (method === 'GET' && url.pathname === '/v2/jobs') { const open = url.searchParams.get('isOpen') === 'true'; return page(state.jobs.filter(job => (job.status !== 'Canceled') === open).map(job => structuredClone(job)).reverse()) }
    if (method === 'GET' && url.pathname === '/v2/timeoff') return page(structuredClone(state.off))
    if (method === 'GET' && url.pathname === '/v2/jobtypes') return page([{ id: 'JT-1', name: 'Dryer Repair' }])
    if (method === 'GET' && url.pathname === '/v2/users') return page([{ id: 'USR-1' }])
    if (method === 'POST' && url.pathname === '/v2/jobs') { if (state.refuse) throw new workiz.WorkizError(422, 'refused'); const job = { ...visit(`NEW-${state.jobs.length}`), ...body }; state.jobs.push(job); return { id: job.id } }
    if (method === 'POST' && url.pathname.endsWith('/team')) return {}
    if (method === 'PUT') { Object.assign(state.jobs.find(job => url.pathname.endsWith(job.id)), body); return {} }
    throw Error(`Unexpected ${method} ${path}`)
  } }
  const counted = { query: (text, values) => { state.queries++; return query(text, values) } }
  const notes = new Map()
  const bucket = { get: async key => notes.has(key) ? { text: async () => notes.get(key) } : null, put: async (key, value) => { if (bucket.broken) throw Error('storage'); notes.set(key, value) } }
  const env = { ATTACHMENTS_BUCKET: bucket, WORKIZ_API_KEY: 'invented' }
  await workiz.setWorkizMode({ query }, 'live')
  const tick = async (calendar = false) => {
    const waits = [], ctx = { waitUntil: promise => waits.push(promise) }
    state.queries = 0
    const open = await quiet.openQuietly(env, ctx, () => counted, () => api, calendar)
    if (open) open.waitUntil(workiz.syncWorkiz(counted, { api, alert: async () => {} }).catch(() => {}))
    while (waits.length) await Promise.all(waits.splice(0))
    return Boolean(open)
  }
  const shift = (key, names, minutes) => { if (!notes.has(key)) return; const value = JSON.parse(notes.get(key)); for (const name of names) if (value[name]) value[name] -= minutes * minute; notes.set(key, JSON.stringify(value)) }
  const rest = minutes => { shift(stateKey, ['ranAt', 'nextAt', 'busyUntil'], minutes); shift(changeKey, ['at'], minutes) }
  const calm = async () => { await tick(); rest(61); await tick() }
  return { query, state, notes, bucket, env, tick, rest, calm, note: () => JSON.parse(notes.get(stateKey)) }
}
const addOrder = (query, id, over = {}) => { const o = { customer: 'Mary Sample', phone: '+13175550101', email: 'mary@example.com', date: inDays(6), window: '1:00 PM - 3:00 PM', status: 'scheduled', ...over }
  return query("insert into jobs(id,customer,phone,email,address,appliance,service_date,service_window,status) values($1,$2,$3,$4,'10 Sample St, Carmel, IN 46032, USA','Dryer repair',$5,$6,$7)", [id, o.customer, o.phone, o.email, o.date, o.window, o.status]) }

test('with nothing to do the database is not asked at all, and at the latest every hour it is', async () => {
  const { state, tick, rest, calm } = await crm([visit('A')])
  assert.equal(await tick(), true, 'no notes yet: as always')
  await calm()
  for (let passed = 5; passed <= 55; passed += 5) {
    rest(5); state.calls = 0
    assert.equal(await tick(), false, `after ${passed} minutes`)
    assert.equal(state.queries, 0)
    assert.equal(state.calls, 2, 'Workiz is still looked at every five minutes')
  }
  rest(5)
  assert.equal(await tick(), true, 'an hour')
  assert.equal(await tick(), false)
})

test('a visit booked, moved or canceled in Workiz reaches the CRM at the next run, as before', async () => {
  const { query, state, tick, rest, calm } = await crm([visit('A')])
  await calm(); rest(5)
  assert.equal(await tick(), false)
  state.jobs.push(visit('B', { date: `${inDays(7)} 13:00:00`, endDate: `${inDays(7)} 15:00:00`, clientInfo: { ...visit('B').clientInfo, primaryPhone: '3175550777' } }))
  rest(5); assert.equal(await tick(), true)
  const orders = () => query("select left(service_date::text,10) as date, service_window as window, status from jobs where phone like '%0777' order by id")
  assert.deepEqual(await orders(), [{ date: inDays(7), window: '1:00 PM - 3:00 PM', status: 'scheduled' }])
  rest(5); assert.equal(await tick(), true, 'looks once more soon after')
  rest(7); await tick(); rest(5); assert.equal(await tick(), false)
  await query("update workiz_links set updated_at=now()-interval '10 minutes'")
  Object.assign(state.jobs[1], { date: `${inDays(8)} 09:00:00`, endDate: `${inDays(8)} 11:00:00` })
  rest(5); assert.equal(await tick(), true)
  assert.deepEqual(await orders(), [{ date: inDays(8), window: '9:00 AM - 11:00 AM', status: 'scheduled' }])
  rest(12); await tick(); rest(5); assert.equal(await tick(), false)
  await query("update workiz_links set updated_at=now()-interval '10 minutes'")
  state.jobs[1].status = 'Canceled'
  rest(5); assert.equal(await tick(), true)
  assert.equal((await orders())[0].status, 'canceled')
  rest(12); await tick(); rest(5); assert.equal(await tick(), false)
  state.off.push({ id: 'T', status: 'approved', startDate: `${inDays(9)} 09:00:00`, endDate: `${inDays(9)} 12:00:00` })
  rest(5); assert.equal(await tick(), true, 'time off')
  assert.equal((await query("select id from availability_blocks where id like 'workiz:%'")).length, 1)
})

test('after any change in the CRM the run works as always for a quarter of an hour', async () => {
  const { env, tick, rest, calm, notes, state, query } = await crm()
  await calm(); rest(5)
  assert.equal(await tick(), false)
  const send = (method, path) => { const waits = []; quiet.noteChange(new Request(`https://crm.test${path}`, { method }), env, { waitUntil: promise => waits.push(promise) }); return Promise.all(waits) }
  await send('GET', '/api/jobs'); await send('POST', '/api/auth/heartbeat'); await send('OPTIONS', '/api/jobs')
  assert.equal(notes.has(changeKey), false, 'looking at the CRM is not a change')
  await send('POST', '/api/jobs')
  await addOrder(query, 'J-1')
  assert.equal(await tick(), true)
  assert.equal(state.jobs.length, 1, 'copied to Workiz')
  for (const expected of [true, true]) { rest(5); assert.equal(await tick(), expected) }
  rest(5); await tick(); rest(12); await tick(); rest(5)
  assert.equal(await tick(), false)
  for (const path of ['/api/public/bookings', '/mcp', '/api/receptionist/retell/webhook', '/api/jobs/J-1']) assert.equal(quiet.changesSomething('POST', path), true, path)
})

test('a connector that only asks does not keep the database awake, a booking through it does', async () => {
  const { env, notes } = await crm()
  let now = Date.now()
  const call = async (body, path = '/mcp/claude') => {
    now += 5 * minute; notes.delete(changeKey)
    const waits = [], request = new Request(`https://crm.test${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })
    quiet.noteChange(request, env, { waitUntil: promise => waits.push(promise) }, now)
    assert.equal(await request.text(), typeof body === 'string' ? body : JSON.stringify(body), 'the connector still reads the whole request')
    await Promise.all(waits)
    return notes.has(changeKey)
  }
  const tool = name => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } })
  for (const method of ['initialize', 'notifications/initialized', 'ping', 'tools/list', 'prompts/list', 'resources/list', 'resources/templates/list', 'resources/read', 'server/discover', 'something/new']) assert.equal(await call({ jsonrpc: '2.0', id: 1, method }), false, method)
  for (const name of ['getBusinessInfo', 'getServices', 'getBusinessPolicies', 'checkServiceArea', 'getAvailableSlots']) { assert.equal(await call(tool(name)), false, name); assert.equal(await call(tool(name), '/mcp'), false, name) }
  for (const name of ['createBooking', 'cancelBooking', 'anythingNew', undefined]) assert.equal(await call(tool(name)), true, String(name))
  assert.equal(await call([tool('getServices'), { method: 'ping' }]), false)
  for (const body of [[tool('getServices'), tool('createBooking')], 'not json', 'null', '{}', `{"method":"ping","x":"${'x'.repeat(40000)}"}`, { method: 'tools/call' }]) assert.equal(await call(body), true)
  assert.equal(quiet.changesSomething('DELETE', '/mcp/claude'), false, 'the end of a connection')
  assert.equal(quiet.changesSomething('DELETE', '/api/jobs/J-1'), true)
  assert.equal(await call({ method: 'ping' }, '/mcp/confirm/guest/finish'), true, 'the confirmation page')
  assert.equal(await call({ method: 'ping' }, '/api/public/bookings'), true)
})

test('client messages go out on time: the run wakes for the next one and ignores those that can never be sent', async () => {
  const { query, tick, rest, calm, note } = await crm()
  await addOrder(query, 'J-1')
  await query("insert into booking_notification_subscriptions(job_id,revision) values('J-1',2)")
  const message = (revision, kind, due, extra = '') => query(`insert into booking_notification_outbox(job_id,revision,kind,payload,due_at${extra && ',attempts'}) values('J-1',$1,$2,'{}',now()+$3::interval${extra})`, [revision, kind, due])
  await message(1, 'reminder', '-2 hours'); await message(2, 'calendar', '-1 hour')
  await calm()
  assert.ok(note().nextAt > Date.now() + 50 * minute, 'an old revision, and a calendar that is not connected')
  await message(2, 'reminder', '22 minutes')
  rest(61); await tick()
  assert.ok(Math.abs(note().nextAt - Date.now() - 22 * minute) < minute)
  rest(5); assert.equal(await tick(), false)
  rest(18); assert.equal(await tick(), true)
  // Still unsent, for example because the mail service did not answer: every run tries, as before.
  await query("update booking_notification_outbox set due_at=now()-interval '1 minute' where kind='reminder' and revision=2")
  rest(61); await tick(); rest(5); assert.equal(await tick(), true); rest(5); assert.equal(await tick(), true)
  await query("update booking_notification_outbox set sent_at=now() where kind='reminder'")
  await tick(); rest(5); assert.equal(await tick(), false)
  await tick(true); rest(61); await tick(true); rest(5); assert.equal(await tick(true), true, 'a connected calendar counts')
})

test('a copy Workiz refused is tried again at its own time', async () => {
  const { query, state, tick, rest, note } = await crm()
  await addOrder(query, 'J-1'); state.refuse = true
  await tick()
  assert.ok(note().nextAt < Date.now() + 5 * minute)
  rest(12); await query("update workiz_links set attempts=3, next_attempt_at=now()+interval '40 minutes'")
  await tick(); rest(5)
  assert.equal(await tick(), false)
  assert.ok(Math.abs(note().nextAt - Date.now() - 35 * minute) < minute)
})

test('any doubt keeps the old behaviour', async () => {
  const { state, tick, rest, calm, bucket, env, notes } = await crm([visit('A')])
  await calm(); rest(5); assert.equal(await tick(), false)
  state.down = true
  for (let run = 0; run < 3; run++) { rest(5); assert.equal(await tick(), true, 'Workiz does not answer') }
  state.down = false
  assert.equal(await tick(), true); rest(12); await tick(); rest(5); assert.equal(await tick(), false)
  notes.set(stateKey, 'broken'); assert.equal(await tick(), true)
  await calm(); rest(5); assert.equal(await tick(), false)
  env.QUIET_DB = 'off'; assert.equal(await tick(), true, 'switched off'); delete env.QUIET_DB
  bucket.broken = true; notes.delete(stateKey)
  for (let run = 0; run < 3; run++) assert.equal(await tick(), true, 'notes can not be saved')
  env.ATTACHMENTS_BUCKET = undefined; assert.equal(await tick(), true)
})

test('events for Nestwise are sent at their time; those waiting for review do not keep the database awake', async () => {
  const { query, tick, rest, calm, note } = await crm()
  if (process.env.QUIET_TEST_PSQL) await query('create schema if not exists nestwise_integration')
  else await query('create schema nestwise_integration')
  await query('create table if not exists nestwise_integration.outbox(id text, status text, attempts integer, lease_until timestamptz, next_attempt_at timestamptz)')
  try {
    await query("insert into nestwise_integration.outbox(id,status,attempts,next_attempt_at) values('review','pending',0,now()-interval '1 day')")
    await calm(); rest(5); assert.equal(await tick(), false)
    await query("insert into nestwise_integration.outbox(id,status,attempts,next_attempt_at) values('later','pending',2,now()+interval '8 minutes')")
    rest(61); await tick()
    assert.ok(Math.abs(note().nextAt - Date.now() - 8 * minute) < minute)
  } finally { if (process.env.QUIET_TEST_PSQL) execFileSync('psql', [process.env.QUIET_TEST_PSQL, '-X', '-q', '-c', 'drop schema nestwise_integration cascade']) }
})

test('a Workiz change that lands while another look at Workiz is running is not lost', async () => {
  const { state, tick, rest, calm, query } = await crm([visit('A')])
  await calm(); rest(5); assert.equal(await tick(), false)
  // The change is seen, but the link itself is busy in another request at that moment.
  state.jobs.push(visit('B', { clientInfo: { ...visit('B').clientInfo, primaryPhone: '3175550777' }, date: `${inDays(7)} 13:00:00`, endDate: `${inDays(7)} 15:00:00` }))
  await query("update workiz_sync_settings set lease_until=now()+interval '3 minutes', last_ok_at=now()+interval '1 second'")
  rest(5); assert.equal(await tick(), true)
  assert.equal((await query("select id from jobs where phone like '%0777'")).length, 0)
  await query('update workiz_sync_settings set lease_until=null, last_run_at=null')
  rest(5); assert.equal(await tick(), true)
  assert.equal((await query("select id from jobs where phone like '%0777'")).length, 1)
})
