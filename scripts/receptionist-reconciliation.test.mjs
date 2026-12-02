import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
function load(relative) {
  const path = resolve(root, relative), module = { exports: {} }, require = createRequire(path)
  new Function('require', 'exports', 'module', ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText)(name => name.startsWith('.') ? load(resolve(dirname(path), `${name}.ts`)) : require(name), module.exports, module)
  return module.exports
}
const { reconcileRetellCalls, reconciliationHealth } = load('worker/receptionist/reconciliation.ts')
const env = { AI_RECEPTIONIST_ENABLED: 'true', AI_RECEPTIONIST_DEPLOYMENT: 'production', AI_RECEPTIONIST_LIVE_ENABLED: 'true',
  RETELL_WEBHOOK_API_KEY: 'synthetic-test-key', RETELL_AGENT_ID: 'synthetic-agent', RETELL_TEST_PHONE: '+13175550100' }
const now = Date.now(), start = now - 20 * 60000, end = start + 700000
const provider = () => ({ call_id: 'call_recovery_test', agent_id: env.RETELL_AGENT_ID, to_number: env.RETELL_TEST_PHONE,
  from_number: '+13175550101', direction: 'inbound', call_type: 'phone_call', call_status: 'ended',
  start_timestamp: start, end_timestamp: end, duration_ms: end - start,
  call_cost: { combined_cost: 315.177777 }, latency: { e2e: { p50: 1352 } }, disconnection_reason: 'user_hangup',
  transcript: 'PRIVATE TRANSCRIPT MUST NEVER BE STORED', recording_url: 'PRIVATE URL', call_analysis: { call_summary: 'PRIVATE SUMMARY' } })
const db = new PGlite()
await db.exec(`create table receptionist_settings(singleton boolean primary key,settings jsonb);
  insert into receptionist_settings values(true,'{"enabled":true,"testMode":false}');
  create table receptionist_calls(id text primary key,provider text,provider_call_id text,caller_phone text,started_at timestamptz,
    ended_at timestamptz,outcome text,summary text,job_id text,cost_cents numeric,latency_ms numeric,duration_ms bigint,disconnect_reason text);
  create table receptionist_events(event_key text primary key,call_id text references receptionist_calls(id),event_type text,created_at timestamptz default now());
  create table receptionist_web_sessions(provider_call_id text);
  create table receptionist_deleted_calls(call_id text primary key);
  create table jobs(id text); create table receptionist_callbacks(call_id text); create table receptionist_notifications(call_id text);`)
const sql = { query: async (q, params) => (await db.query(q, params)).rows }
async function reset() {
  await db.exec('delete from receptionist_events; delete from receptionist_deleted_calls; delete from receptionist_web_sessions; delete from receptionist_calls;')
  await sql.query(`insert into receptionist_calls(id,provider,provider_call_id,caller_phone,started_at,outcome,summary,cost_cents)
    values('retell:call_recovery_test','retell','call_recovery_test','+13175550101',$1,'in_progress','',0)`, [new Date(start)])
}
const json = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })
async function saved() { return (await sql.query('select * from receptionist_calls'))[0] }
async function state() { return (await sql.query('select event_type from receptionist_events'))[0]?.event_type }
test('recovery preserves exact provider metrics without booking, callback, notification, transcript or analysis', async () => {
  await reset(); let requests = 0
  const fetcher = async (url, options) => {
    requests++; assert.equal(url, 'https://api.retellai.com/v2/get-call/call_recovery_test')
    assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'manual')
    assert.equal(options.headers.Authorization, 'Bearer synthetic-test-key'); return json(provider())
  }
  const result = await reconcileRetellCalls(sql, env, fetcher, now)
  assert.deepEqual(result, { checked: 1, recovered: 1, deferred: 0, failed: 0 })
  const call = await saved()
  assert.equal(call.outcome, 'ended'); assert.equal(call.ended_at.getTime(), end)
  assert.equal(Number(call.cost_cents), 315.177777); assert.equal(Number(call.duration_ms), 700000)
  assert.equal(call.summary, ''); assert.equal(call.job_id, null); assert.equal(await state(), 'call_reconciled')
  for (const table of ['jobs', 'receptionist_callbacks', 'receptionist_notifications']) assert.equal((await sql.query(`select count(*)::int as n from ${table}`))[0].n, 0)
  await reconcileRetellCalls(sql, env, fetcher, now); assert.equal(requests, 1)
  assert.equal((await reconciliationHealth(sql)).recovered_calls, 1)
})
test('concurrent cron runs claim one provider request', async () => {
  await reset(); let requests = 0
  await Promise.all([1, 2, 3].map(() => reconcileRetellCalls(sql, env, async () => { requests++; return json(provider()) }, now)))
  assert.equal(requests, 1)
})
test('no elapsed-time inference: an ongoing call stays in progress', async () => {
  await reset(); const data = { ...provider(), call_status: 'ongoing' }; delete data.end_timestamp
  const result = await reconcileRetellCalls(sql, env, async () => json(data), now)
  assert.equal(result.deferred, 1); assert.equal((await saved()).ended_at, null)
  assert.equal(await state(), 'call_reconcile_ongoing')
})
test('provider identity, caller, status and timestamp checks fail closed', async () => {
  for (const patch of [{ call_id: 'other' }, { agent_id: 'other' }, { to_number: '+13175550999' },
    { from_number: '+13175550999' }, { call_type: 'web_call' }, { direction: 'outbound' },
    { start_timestamp: start + 10000 }, { end_timestamp: undefined }, { end_timestamp: start - 1 }]) {
    await reset(); const result = await reconcileRetellCalls(sql, env, async () => json({ ...provider(), ...patch }), now)
    assert.equal(result.failed, 1); assert.equal((await saved()).ended_at, null)
  }
})
test('provider outage, redirects, malformed JSON and oversized responses retain pending call and allow bounded retries', async () => {
  for (const fetcher of [async () => new Response('unavailable', { status: 503 }), async () => new Response('', { status: 302 }),
    async () => { throw Error('synthetic timeout') }, async () => new Response('{', { headers: { 'content-type': 'application/json' } }),
    async () => new Response('x'.repeat(8 * 1024 * 1024 + 1), { headers: { 'content-type': 'application/json' } })]) {
    await reset(); assert.equal((await reconcileRetellCalls(sql, env, fetcher, now)).failed, 1)
    assert.equal((await saved()).ended_at, null); assert.equal(await state(), 'call_reconcile_failed')
    let requests = 0
    await reconcileRetellCalls(sql, env, async () => { requests++; return json(provider()) }, now)
    assert.equal(requests, 0)
    await sql.query("update receptionist_events set created_at=now()-interval '16 minutes'")
    await reconcileRetellCalls(sql, env, async () => { requests++; return json(provider()) }, now)
    assert.equal(requests, 1); assert.equal(await state(), 'call_reconciled')
  }
})
test('late signed analysis and deletion win over in-flight provider recovery', async () => {
  for (const deletion of [false, true]) {
    await reset()
    const fetcher = async () => {
      if (deletion) await sql.query("insert into receptionist_deleted_calls values('retell:call_recovery_test')")
      else {
        await sql.query("insert into receptionist_events(event_key,call_id,event_type) values('native-analysis','retell:call_recovery_test','call_analyzed')")
        await sql.query('update receptionist_calls set cost_cents=999')
      }
      return json(provider())
    }
    assert.equal((await reconcileRetellCalls(sql, env, fetcher, now)).recovered, 0)
    assert.equal((await saved()).ended_at, null)
    if (!deletion) assert.equal(Number((await saved()).cost_cents), 999)
  }
})
test('missing cost is never invented and receives a later retry', async () => {
  await reset(); const data = provider(); delete data.call_cost
  await reconcileRetellCalls(sql, env, async () => json(data), now)
  assert.equal((await saved()).outcome, 'ended'); assert.equal(await state(), 'call_reconcile_waiting_metrics')
  await sql.query("update receptionist_events set created_at=now()-interval '16 minutes'")
  await reconcileRetellCalls(sql, env, async () => json(provider()), now)
  assert.equal(Number((await saved()).cost_cents), 315.177777)
})
test('preview, disabled settings, deleted calls, web calls and fresh calls cannot trigger recovery', async () => {
  const noFetch = async () => { throw Error('fetch must not run') }
  for (const patch of [{ AI_RECEPTIONIST_DEPLOYMENT: 'preview' }, { AI_RECEPTIONIST_LIVE_ENABLED: 'false' }, { RETELL_WEBHOOK_API_KEY: '' }]) {
    await reset(); assert.equal((await reconcileRetellCalls(sql, { ...env, ...patch }, noFetch, now)).checked, 0)
  }
  for (const query of ["insert into receptionist_deleted_calls values('retell:call_recovery_test')",
    "insert into receptionist_web_sessions values('call_recovery_test')", "update receptionist_calls set started_at=now()",
    "update receptionist_settings set settings='{}'::jsonb"]) {
    await reset(); await sql.query(query)
    assert.equal((await reconcileRetellCalls(sql, env, noFetch, now)).checked, 0)
  }
  await db.close()
})
