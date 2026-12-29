// Past orders from Workiz against a real PostgreSQL engine and a stand-in Workiz. All people and phones are made up.
// Without node_modules: HISTORY_TEST_PSQL="host=... dbname=..." node --test scripts/past-orders.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { after, test } from 'node:test'
import { pastOrdersRoute, plainText, withoutCrmOrders } from '../worker/pastOrders.ts'

async function database() {
  let sql
  if (process.env.HISTORY_TEST_PSQL) {
    const schema = `history_${process.pid}_${Math.random().toString(36).slice(2, 8)}`
    const quote = value => value === null || value === undefined ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`
    const run = text => execFileSync('psql', [process.env.HISTORY_TEST_PSQL, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'],
      { input: `set search_path=${schema};set client_min_messages=warning;\n${text}`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
    run(`create schema ${schema};`)
    sql = { async query(text, values = []) {
      if (/^\s*create/i.test(text) || !values.length && /^\s*insert/i.test(text)) { run(`${text};`); return [] }
      // A real prepared statement, so parameter types are checked as the live driver would have them.
      const call = values.length ? `(${values.map(quote).join(',')})` : ''
      const out = run(`prepare q as with r as (${text}) select coalesce(json_agg(r),'[]') from r; execute q${call};`)
      return JSON.parse(out.trim())
    } }
  } else {
    const { PGlite } = await import('@electric-sql/pglite')
    const db = new PGlite()
    sql = { query: async (text, values = []) => (await db.query(text, values)).rows }
  }
  await sql.query('create table jobs(id text primary key, customer text not null, phone text, service_date date, status text)')
  await sql.query("insert into jobs values('J-1','Known Person','+1 (317) 555-0101','2026-10-05','complete')")
  return sql
}
const withClients = async sql => {
  await sql.query("create table crm_clients(id text primary key, phone_digits text, source text, source_id text)")
  await sql.query("insert into crm_clients values('client:workiz:1002','3175550102','workiz','1002'),('client:workiz:1003','','workiz','1003')")
}
const job = (serialId, over = {}, client = {}) => ({
  id: `JOB-${serialId}`, uuid: `U${serialId}`, serialId, name: '', status: 'Done', date: '2025-05-13 09:00:00', endDate: '2025-05-13 11:00:00', isAllDay: false,
  jobType: { id: 'JT-1', name: 'Dryer repair' }, description: '<p>No heat&nbsp;&amp; noise</p><p>Second floor</p>', totalPrice: 250, amountDue: 0,
  clientInfo: { serialId: 1002, firstName: 'Pat', lastName: "O'Neil", primaryPhone: '3175550102', secondaryPhone: '', email: 'pat@example.com',
    addressDetails: { address: '1 First St', unit: '', city: 'Fishers', state: 'Indiana', zipCode: '46038' }, ...client },
  lineItems: [{ name: 'Heating element', description: 'part', quantity: 1, price: 250, total: 250 }],
  payments: [{ date: '2025-05-13 10:40:00', amount: 250, type: 'check', status: 'succeeded', confirmationCode: 'secret-code' }, { date: '2025-05-13 10:30:00', amount: 250, type: 'credit', status: 'failed' }],
  notes: [{ techName: 'A', note: 'Element replaced', timestamp: '2025-05-13 10:45:00' }], tags: [{ id: 'T', name: 'Work is done' }], ...over,
})
const workiz = (jobs, seen = [], hasMore = false) => async (url, init) => { seen.push([String(url), init]); return new Response(JSON.stringify({ data: jobs, hasMore }), { status: 200 }) }
const call = (sql, method, path, body, fetcher) => pastOrdersRoute(sql, new Request(`https://crm.test${path}`, { method, body: body && JSON.stringify(body) }), path, 'key-1', fetcher)
const span = { batch: 'h-1', from: '2025-01-01', to: '2025-12-31', page: 1 }
const find = async (sql, phone, client = '') => (await call(sql, 'POST', '/api/past-orders/find', { phone, client })).value

test('a page is only looked at first, then added once, shown in the card, and taken back whole', async () => {
  const sql = await database(), seen = []
  await withClients(sql)
  const jobs = [job(10), job(11, { status: 'Canceled', totalPrice: 0, payments: [], date: '2025-06-01 13:00:00', endDate: '2025-06-01 15:00:00' }),
    job(12, { date: null }), job(13, { date: '2099-01-01 09:00:00' }), job(14, {}, { serialId: 1999 }), job(15, {}, { serialId: 1003, primaryPhone: '0' }), job(16, {}, { serialId: 7777, primaryPhone: '3175559999' })]
  const dry = await call(sql, 'POST', '/api/past-orders/import', { ...span, skip_clients: ['1999'], dry_run: true }, workiz(jobs, seen, true))
  assert.deepEqual([dry.value.read, dry.value.added, dry.value.would_add, dry.value.has_more], [7, 0, 4, true])
  assert.deepEqual(dry.value.skipped, [{ source_id: '12', reason: 'no date' }, { source_id: '13', reason: 'not past yet' }, { source_id: '14', reason: 'client left out' }])
  assert.deepEqual(dry.value.unmatched, ['16'])
  assert.deepEqual(await find(sql, '3175550102'), [])
  assert.equal((await call(sql, 'POST', '/api/past-orders/import', { ...span, skip_clients: ['1999'] }, workiz(jobs, seen))).value.added, 4)
  assert.equal((await call(sql, 'POST', '/api/past-orders/import', { ...span, batch: 'h-2', skip_clients: ['1999'] }, workiz(jobs, seen))).value.added, 0)
  for (const [url, init] of seen) { // Workiz is only read.
    assert.equal(init.method ?? 'GET', 'GET')
    assert.match(url, /^https:\/\/api\.workiz\.com\/crm\/api\/v2\/jobs\?.*dateOperator=between&date=2025-01-01_2025-12-31$/)
  }
  const [canceled, done] = await find(sql, '+1 (317) 555-0102')
  assert.deepEqual([canceled.number, canceled.status, done.number, done.customer, done.service_date, done.service_window], ['11', 'Canceled', '10', "Pat O'Neil", '2025-05-13', '9:00 AM - 11:00 AM'])
  assert.deepEqual([done.description, done.address, done.total, done.link], ['No heat & noise\nSecond floor', '1 First St, Fishers, IN 46038', 250, 'https://app.workiz.com/root/job/U10/details'])
  assert.deepEqual(done.payments, [{ date: '2025-05-13 10:40:00', type: 'check', amount: 250, pending: false }])
  assert.deepEqual([done.notes[0].text, done.items[0].name, done.tags], ['Element replaced', 'Heating element', ['Work is done']])
  assert.ok(!JSON.stringify(await sql.query('select * from crm_past_orders')).includes('secret-code'))
  assert.deepEqual((await find(sql, '', 'client:workiz:1003')).map(row => row.number), ['15'])
  assert.deepEqual(await find(sql, '3175550000'), [])
  assert.deepEqual(await find(sql, ''), [])
  const summary = { batch: 'h-1', orders: 4, clients: 3, first: '2025-05-13', last: '2025-06-01' }
  assert.deepEqual((await call(sql, 'GET', '/api/past-orders')).value, [summary])
  assert.deepEqual((await call(sql, 'DELETE', '/api/past-orders/import/h-2')).value, { removed: 0 })
  assert.deepEqual((await call(sql, 'DELETE', '/api/past-orders/import/h-1')).value, { removed: 4 })
  assert.deepEqual(await sql.query('select count(*)::int as n from crm_past_orders'), [{ n: 0 }])
  assert.deepEqual(await sql.query('select id, status from jobs'), [{ id: 'J-1', status: 'complete' }]) // the CRM's own orders are untouched
})

test('a visit that is already a CRM order is not shown twice', async () => {
  const sql = await database()
  const known = { serialId: 5, primaryPhone: '3175550101' }
  const jobs = [job(20, { date: '2026-10-05 09:00:00' }, known), job(21, { date: '2026-10-08 09:00:00' }, known), job(22, { date: '2026-03-01 09:00:00' }, known)]
  await call(sql, 'POST', '/api/past-orders/import', { ...span, from: '2026-01-01', to: '2026-12-28' }, workiz(jobs))
  assert.deepEqual((await find(sql, '3175550101')).map(row => row.number), ['21', '22'])
  const one = (service_date, status) => ({ service_date, status }), order = (id, service_date, status) => ({ id, service_date, status })
  assert.equal(withoutCrmOrders([one('2026-12-11', 'Done')], [order('a', '2026-12-12', 'complete')]).length, 0)
  assert.equal(withoutCrmOrders([one('2026-12-11', 'Done')], [order('a', '2026-12-15', 'complete')]).length, 1)
  assert.equal(withoutCrmOrders([one('2026-12-22', 'Canceled')], [order('a', '2026-12-23', 'complete')]).length, 1)
  assert.equal(withoutCrmOrders([one('2026-12-11', 'Done'), one('2026-12-12', 'Done')], [order('a', '2026-12-12', 'complete')]).length, 1)
})

test('wrong requests and Workiz refusals are answered plainly and add nothing', async () => {
  const sql = await database()
  const bad = (over, fetcher = workiz([])) => call(sql, 'POST', '/api/past-orders/import', { ...span, ...over }, fetcher).then(result => result.status)
  assert.deepEqual([await bad({ batch: 'A B' }), await bad({ to: '2027-01-01' }), await bad({ from: 'x' }), await bad({ page: 0 })], [400, 400, 400, 400])
  assert.equal(await bad({}, async () => new Response('', { status: 429 })), 429)
  assert.equal(await bad({}, async () => new Response('', { status: 403 })), 502)
  assert.equal(await bad({}, async () => new Response('{"data":"x"}')), 502)
  assert.equal((await pastOrdersRoute(sql, new Request('https://crm.test/x', { method: 'POST', body: JSON.stringify(span) }), '/api/past-orders/import', undefined)).status, 400)
  assert.equal((await call(sql, 'POST', '/api/past-orders', {})).status, 404)
  assert.equal(plainText('<script>x</script>a<br>b &lt;i&gt; &#39;c&#39;\n\n\n\nd < 5'), "xa\nb <i> 'c'\n\nd < 5")
})

const linkTitle = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'
const live = `function json(params) {
  throw Error("wrong json helper");
}
async function requireAuth(request, sql) {
  return { role: request.headers.get("x-role") };
}
function requireOwner(user) {
  if (user.role !== "owner") throw Object.assign(Error("Forbidden"), { status: 403 });
}
function getSql(env) {
  return env.sql;
}
function json2(body2, request, env, status = 200) {
  return new Response(JSON.stringify(body2), { status });
}
var index_default = {
  async fetch(request, env, ctx) {
    const mcpPath = new URL(request.url).pathname;
    if (mcpPath === "/mcp") return new Response("mcp");
    const url2 = new URL(request.url);
    try {
      if (url2.pathname.startsWith("/api/nestwise/")) {
        return json2({ nestwise: true }, request, env);
      }
      return json2({ error: "Not found" }, request, env, 404);
    } catch (error) {
      return json2({ error: error.message }, request, env, error.status || 500);
    }
  }
};
export {
  index_default as default
};
${linkTitle} Inert.
var WorkizSync20261227 = (() => {
return {};
})();
`
const folder = mkdtempSync(join(tmpdir(), 'history-patch-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const patch = (text, name, script = 'past-orders') => {
  const [before, result] = [join(folder, `${name}-before.js`), join(folder, `${name}.mjs`)]
  writeFileSync(before, text)
  execFileSync(process.execPath, [`scripts/${script}-live-patch.mjs`, before, result], { stdio: 'pipe' })
  return result
}

test('the patched bundle with the client list answers as before, history is owner-only, and the Workiz link stays last', async () => {
  const file = patch(readFileSync(patch(live, 'clients', 'clients'), 'utf8'), 'good'), text = readFileSync(file, 'utf8')
  assert.ok(text.indexOf('PastOrders20261229 = ') < text.indexOf(linkTitle))
  assert.ok(text.trimEnd().endsWith('return {};\n})();'))
  const worker = (await import(pathToFileURL(file))).default
  const queries = [], env = { sql: { async query(query) { queries.push(query); return [] } } }
  const ask = async (path, role, init = {}) => { const response = await worker.fetch(new Request(`https://crm.test${path}`, { ...init, headers: { 'x-role': role } }), env, {}); return [response.status, await response.text()] }
  assert.deepEqual(await ask('/api/nestwise/x', 'owner'), [200, '{"nestwise":true}'])
  assert.deepEqual(await ask('/api/other', 'owner'), [404, '{"error":"Not found"}'])
  assert.deepEqual(await ask('/api/clients', 'owner'), [200, '[]'])
  queries.length = 0
  assert.equal((await ask('/api/past-orders', 'technician'))[0], 403)
  assert.equal((await ask('/api/past-orders/find', 'technician', { method: 'POST', body: '{"phone":"3175550101"}' }))[0], 403)
  assert.equal(queries.length, 0)
  assert.deepEqual(await ask('/api/past-orders', 'owner'), [200, '[]'])
  assert.deepEqual(await ask('/api/past-orders/import', 'owner', { method: 'POST', body: '{}' }), [400, '{"error":"WORKIZ_API_KEY is not set"}'])
  assert.throws(() => patch(text, 'twice'))
  assert.throws(() => patch(live.replaceAll('json2', 'json3'), 'renamed'))
})
