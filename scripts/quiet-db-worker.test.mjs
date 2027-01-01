// The five-minute run of the whole Worker on an in-memory PostgreSQL: a quiet night asks the database once an hour, a busy minute works as always.
// APPROVAL_WORKER=<bundle> runs it on a patched server bundle.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createLab } from './fixtures/approval-lab.mjs'

const notes = new Map()
const bucket = { get: async key => notes.has(key) ? { text: async () => notes.get(key) } : null, put: async (key, value) => { notes.set(key, value) } }
const stateKey = 'system/quiet-db/state.json', changeKey = 'system/quiet-db/change.json', minute = 60000
let lab, asked = 0, workizAsked = 0, jobs = []
before(async () => {
  lab = await createLab({ ATTACHMENTS_BUCKET: bucket, WORKIZ_API_KEY: 'invented' })
  const quietFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url)
    if (url.host !== 'api.workiz.com') return quietFetch(input, init)
    workizAsked++
    return Response.json({ data: url.pathname.endsWith('/v2/jobs') && url.searchParams.get('isOpen') === 'true' ? jobs : [], hasMore: false })
  }
  const sql = globalThis.approvalLabSql, query = sql.query
  sql.query = (...args) => { asked++; return query(...args) }
  const { bookingNotificationSchema } = await import('../worker/bookingNotificationSchema.ts')
  for (const text of bookingNotificationSchema) await lab.db.query(text)
  await lab.db.exec('create table if not exists availability_blocks(id text primary key, blocked_date date not null, service_window text, all_day boolean not null default false, reason text, created_by_user_id text, created_at timestamptz not null default now(), unique(blocked_date, service_window, all_day))')
  assert.equal((await lab.api('POST', 'workiz-sync', { mode: 'live' }, lab.token)).status, 200)
})
after(async () => { await lab?.close() })
const pass = minutes => { for (const [key, names] of [[stateKey, ['ranAt', 'nextAt', 'busyUntil']], [changeKey, ['at']]]) {
  if (!notes.has(key)) continue
  const value = JSON.parse(notes.get(key)); for (const name of names) if (value[name]) value[name] -= minutes * minute
  notes.set(key, JSON.stringify(value)) } }
const tick = async () => { asked = 0; await lab.cron(); return asked }

test('a quiet night: the database is opened once an hour instead of every five minutes', async () => {
  await tick(); pass(61); await tick()
  let opened = 0
  for (let run = 0; run < 96; run++) { pass(5); if (await tick()) opened++ }
  assert.equal(opened, 8, 'eight hours')
  assert.ok(workizAsked > 190, 'Workiz is looked at every time')
})

test('a saved order, and a visit booked in Workiz, are handled at the next run', async () => {
  pass(5); await tick(); pass(5)
  const date = new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10)
  jobs = [{ id: 'W-1', status: 'Submitted', date: `${date} 09:00:00`, endDate: `${date} 11:00:00`, isScheduled: true, jobType: { name: 'Dryer Repair' }, team: [{ id: 'U' }],
    clientInfo: { firstName: 'Test', lastName: 'Person', primaryPhone: '3175550777', addressDetails: { country: 'US', state: 'IN', city: 'Carmel', zipCode: '46032', address: '10 Sample St', latitude: 39.97, longitude: -86.12 } } }]
  assert.ok(await tick() > 0)
  assert.equal((await lab.db.query("select id from jobs where phone like '%0777'")).rows.length, 1)
  pass(61); await tick(); pass(5); assert.equal(await tick(), 0)
  await lab.api('GET', 'jobs', undefined, lab.token); await lab.api('POST', 'auth/heartbeat', {}, lab.token)
  assert.equal(await tick(), 0, 'looking at the CRM changes nothing')
  notes.delete(changeKey)
  const now = Date.now; Date.now = () => now() + 2 * minute // a change is noted at most once a minute
  await lab.api('POST', 'availability-blocks', { date, allDay: true }, lab.token)
  assert.ok(notes.has(changeKey), 'a change is noted')
  assert.ok(await tick() > 0)
})
