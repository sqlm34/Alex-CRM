// Client directory against a real PostgreSQL engine. All people and phones are made up.
// Without node_modules: CLIENTS_TEST_PSQL="host=... dbname=..." node --test scripts/clients.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { after, test } from 'node:test'
import { clientDirectoryRoute } from '../worker/clientDirectory.ts'

async function database() {
  let sql
  if (process.env.CLIENTS_TEST_PSQL) {
    const schema = `clients_${process.pid}_${Math.random().toString(36).slice(2, 8)}`
    const quote = value => value === null || value === undefined ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`
    const run = text => execFileSync('psql', [process.env.CLIENTS_TEST_PSQL, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'],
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
  await sql.query('create table jobs(id text primary key, customer text not null, phone text not null, address text not null)')
  await sql.query("insert into jobs values('J-1','Known Person','+1 (317) 555-0101','10 Sample St, Carmel, IN 46032')")
  return sql
}
const call = (sql, method, path, body) => clientDirectoryRoute(sql, new Request(`https://crm.test${path}`, { method, body: body && JSON.stringify(body) }), path)
const person = (source_id, over = {}) => ({ source_id, customer: `Person ${source_id}`, phone: '(317) 555-0200', email: '', address: '1 First St, Fishers, IN 46038', ...over })

test('an import adds only unknown clients, twice changes nothing, and it can be taken back whole', async () => {
  const sql = await database()
  const clients = [person('1', { phone: '3175550101' }), person('2', { customer: "Pat O'Neil", email: 'pat@example.com' }), person('3', { address: '1 First Street, Fishers' }),
    person('4', { address: '22 Second St, Carmel' }), person('5', { phone: '' }), person('6', { phone: '' })]
  const dry = await call(sql, 'POST', '/api/clients/import', { source: 'workiz', batch: 'b-1', dry_run: true, clients })
  assert.equal(dry.value.added, 0)
  assert.equal(dry.value.would_add, 4)
  assert.deepEqual(dry.value.skipped, [{ source_id: '1', reason: 'has an order' }, { source_id: '3', reason: 'same phone and house' }])
  assert.deepEqual((await call(sql, 'GET', '/api/clients')).value, [])
  assert.equal((await call(sql, 'POST', '/api/clients/import', { source: 'workiz', batch: 'b-0', clients: clients.slice(0, 2) })).value.added, 1)
  assert.equal((await call(sql, 'POST', '/api/clients/import', { source: 'workiz', batch: 'b-1', clients })).value.added, 3)
  assert.equal((await call(sql, 'POST', '/api/clients/import', { source: 'workiz', batch: 'b-1', clients })).value.added, 0)
  const list = (await call(sql, 'GET', '/api/clients')).value
  assert.deepEqual(list.map(row => row.id).sort(), ['client:workiz:2', 'client:workiz:4', 'client:workiz:5', 'client:workiz:6'])
  assert.equal(list.find(row => row.source_id === '2').customer, "Pat O'Neil")
  assert.deepEqual((await call(sql, 'DELETE', '/api/clients/import/b-1')).value, { removed: 3 })
  assert.equal((await call(sql, 'GET', '/api/clients')).value.length, 1)
  assert.deepEqual(await sql.query('select id from jobs'), [{ id: 'J-1' }])
})

test('a client can be corrected, and wrong requests are refused', async () => {
  const sql = await database()
  await call(sql, 'POST', '/api/clients/import', { source: 'workiz', batch: 'b-1', clients: [person('2')] })
  const saved = await call(sql, 'PATCH', '/api/clients/client%3Aworkiz%3A2', { customer: 'New Name', phone: '317 555 0201', email: 'a@example.com', address: '1 First St' })
  assert.deepEqual([saved.status, saved.value.customer, saved.value.phone], [200, 'New Name', '317 555 0201'])
  assert.equal((await call(sql, 'PATCH', '/api/clients/client%3Aworkiz%3A2', { customer: ' ' })).status, 400)
  assert.equal((await call(sql, 'PATCH', '/api/clients/client%3Aworkiz%3A9', { customer: 'X' })).status, 404)
  assert.equal((await call(sql, 'POST', '/api/clients/import', { source: 'workiz', batch: 'b-1', clients: [] })).status, 400)
  assert.equal((await call(sql, 'POST', '/api/clients/import', { source: 'workiz', batch: 'b-1', clients: [person('7', { customer: '' })] })).status, 400)
  assert.equal((await call(sql, 'POST', '/api/clients', {})).status, 404)
  assert.equal((await call(sql, 'DELETE', '/api/clients/import/%25')).status, 404)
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
const folder = mkdtempSync(join(tmpdir(), 'clients-patch-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const patch = (text, name) => {
  const [before, result] = [join(folder, `${name}-before.js`), join(folder, `${name}.mjs`)]
  writeFileSync(before, text)
  execFileSync(process.execPath, ['scripts/clients-live-patch.mjs', before, result], { stdio: 'pipe' })
  return result
}

test('the patched bundle answers as before, clients are owner-only, and the Workiz link stays last', async () => {
  const file = patch(live, 'good'), text = readFileSync(file, 'utf8')
  assert.ok(text.indexOf('ClientDirectory20261228 = ') < text.indexOf(linkTitle))
  assert.ok(text.trimEnd().endsWith('return {};\n})();'))
  const worker = (await import(pathToFileURL(file))).default
  const queries = [], env = { sql: { async query(query) { queries.push(query); return [] } } }
  const ask = async (path, role) => { const response = await worker.fetch(new Request(`https://crm.test${path}`, { headers: { 'x-role': role } }), env, {}); return [response.status, await response.text()] }
  assert.deepEqual(await ask('/api/nestwise/x', 'owner'), [200, '{"nestwise":true}'])
  assert.deepEqual(await ask('/api/other', 'owner'), [404, '{"error":"Not found"}'])
  assert.equal((await ask('/api/clients', 'technician'))[0], 403)
  assert.equal(queries.length, 0)
  assert.deepEqual(await ask('/api/clients', 'owner'), [200, '[]'])
  assert.throws(() => patch(text, 'twice'))
  assert.throws(() => patch(live.replaceAll('json2', 'json3'), 'renamed'))
})
