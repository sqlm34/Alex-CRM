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
  const path = resolve(root, relative)
  const module = { exports: {} }
  new Function('require', 'exports', 'module', ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText)(createRequire(path), module.exports, module)
  return module.exports
}
const review = load('worker/receptionist/call-review.ts')

const now = Date.now()
const retellCall = (over = {}) => ({
  call_id: 'call_abc', call_status: 'ended', agent_version: 64, from_number: '+13175550142',
  start_timestamp: now - 200_000, end_timestamp: now - 20_000 - 10 * 60_000, duration_ms: 125_000, disconnection_reason: 'user_hangup',
  call_analysis: { call_summary: 'Caller asked about a dryer seal.', user_sentiment: 'Neutral', call_successful: false },
  transcript_with_tool_calls: [
    { role: 'agent', content: 'Thanks for calling Alex Appliance Repair, this is Emily.', words: [{ start: 0.4 }] },
    { role: 'user', content: 'How much for a dryer seal?', words: [{ start: 3.1 }] },
    { role: 'tool_call_invocation', name: 'getBusinessPolicies', arguments: '{}' },
    { role: 'tool_call_result', content: '{"diagnosticFee":"$89"}' },
  ],
  ...over,
})

test('review email has marker, facts and transcript with tool calls', () => {
  const mail = review.callReviewEmail(retellCall(), { id: 'retell:call_abc', outcome: 'ended', caller_phone: '+13175550142', summary: 'Dryer seal price question' })
  assert.match(mail.subject, /^\[Emily call review\] .* · 2:05 · no booking · v64$/)
  assert.match(mail.text, /Agent version: 64/)
  assert.match(mail.text, /Ended by: user_hangup/)
  assert.match(mail.text, /Retell summary: Caller asked about a dryer seal\./)
  assert.match(mail.text, /Emily's saved summary: Dryer seal price question/)
  assert.match(mail.text, /\[3\.1s\] Caller: How much for a dryer seal\?/)
  assert.match(mail.text, /-> tool getBusinessPolicies\(\{\}\)/)
  assert.match(mail.text, /<- result: \{"diagnosticFee":"\$89"\}/)
  assert.doesNotMatch(mail.text, /Callback reason/)
})

test('booked and callback outcomes are labelled', () => {
  assert.match(review.callReviewEmail(retellCall(), { id: 'x', job_id: 'job_1' }).subject, /· booked ·/)
  assert.match(review.callReviewEmail(retellCall(), { id: 'x', outcome: 'callback_requested', callback_reason: 'wants Alex' }).text, /Callback reason: wants Alex/)
})

test('on by default when keys exist, with a false kill switch', () => {
  const keys = { RETELL_API_KEY: 'k', RESEND_API_KEY: 'r', INVOICE_FROM_EMAIL: 'a@b.c' }
  assert.equal(review.callReviewEnabled({}), false)
  assert.equal(review.callReviewEnabled({ RETELL_API_KEY: 'k', RESEND_API_KEY: 'r' }), false)
  assert.equal(review.callReviewEnabled(keys), true)
  assert.equal(review.callReviewEnabled({ ...keys, AI_RECEPTIONIST_REVIEW_EMAIL_ENABLED: 'false' }), false)
})

async function database() {
  const db = new PGlite()
  await db.exec(`create table receptionist_calls(id text primary key, provider text, provider_call_id text, caller_phone text,
      started_at timestamptz default now(), ended_at timestamptz, outcome text default 'in_progress', summary text default '', job_id text);
    create table receptionist_events(event_key text primary key, call_id text, event_type text, created_at timestamptz default now());
    create table receptionist_callbacks(call_id text primary key, customer text, phone text, reason text);
    create table receptionist_web_sessions(provider_call_id text);`)
  const sql = { query: async (text, values = []) => (await db.query(text, values)).rows }
  return { db, sql }
}

test('sends one email per ended phone call and never twice', async () => {
  const { db, sql } = await database()
  await db.exec(`insert into receptionist_calls(id,provider,provider_call_id,caller_phone,started_at,ended_at) values
    ('retell:a','retell','a','+1',now()-interval '10 minutes',now()-interval '5 minutes'),
    ('retell:live','retell','live','+1',now()-interval '1 minute',null),
    ('retell:web','retell','web','+1',now()-interval '10 minutes',now()-interval '5 minutes'),
    ('retell:old','retell','old','+1',now()-interval '5 days',now()-interval '5 days');
    insert into receptionist_web_sessions values ('web');`)
  const sent = []
  const deps = { fetchCall: async id => retellCall({ call_id: id }), send: async mail => { sent.push(mail) } }
  assert.deepEqual(await review.processCallReviewEmails(sql, deps), { sent: 1 })
  assert.deepEqual(await review.processCallReviewEmails(sql, deps), { sent: 0 })
  assert.equal(sent.length, 1)
  assert.match(sent[0].text, /CRM call: retell:a/)
  const [event] = await sql.query("select event_type from receptionist_events where event_key='retell:a:call_review'")
  assert.equal(event.event_type, 'call_review_sent')
})

test('waits for Retell analysis on a fresh call and retries after a failure', async () => {
  const { db, sql } = await database()
  await db.exec(`insert into receptionist_calls(id,provider,provider_call_id,caller_phone,started_at,ended_at) values
    ('retell:b','retell','b','+1',now()-interval '4 minutes',now()-interval '2 minutes')`)
  let analysis = {}
  let fail = true
  const sent = []
  const deps = {
    fetchCall: async () => retellCall({ end_timestamp: Date.now() - 120_000, call_analysis: analysis }),
    send: async mail => { if (fail) throw new Error('down'); sent.push(mail) },
  }
  assert.deepEqual(await review.processCallReviewEmails(sql, deps), { sent: 0 })
  assert.equal((await sql.query('select * from receptionist_events')).length, 0)
  analysis = { call_summary: 'ok' }
  assert.deepEqual(await review.processCallReviewEmails(sql, deps), { sent: 0 })
  assert.equal((await sql.query('select * from receptionist_events')).length, 0)
  fail = false
  assert.deepEqual(await review.processCallReviewEmails(sql, deps), { sent: 1 })
})
