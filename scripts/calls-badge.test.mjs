// node --test scripts/calls-badge.test.mjs, needs a local PostgreSQL: DATABASE_URL=postgres://... and psql. Runs the exact one-line code of the live patch.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { applyPatch, edits, functions } from './calls-badge-live-patch.mjs'

const url = process.env.DATABASE_URL
const quote = value => `'${String(value).replaceAll("'", "''")}'`
const sql = { query: async (text, params = []) => {
  const filled = text.replace(/\$(\d+)/g, (_, n) => quote(params[n - 1]))
  const isSelect = /^select/i.test(filled)
  const result = execFileSync('psql', [url, '-qtAX', '-v', 'ON_ERROR_STOP=1', '-c', isSelect ? `select coalesce(json_agg(q),'[]') from (${filled}) q` : filled], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return isSelect ? JSON.parse(result) : []
} }
class ReceptionistError extends Error {}
const { newCalls, markCallsSeen } = new Function('ReceptionistError', `${functions}; return { newCalls, markCallsSeen }`)(ReceptionistError)
const call = (id, at) => sql.query(`insert into receptionist_calls(id,started_at) values(${quote(id)},${at})`)

test('counts calls after the last look, for the account', { skip: !url }, async () => {
  await sql.query('drop table if exists receptionist_calls_seen, receptionist_callbacks, receptionist_calls')
  await sql.query('create table receptionist_calls(id text primary key, started_at timestamptz not null)')
  await sql.query("create table receptionist_callbacks(call_id text, status text default 'pending')")
  const midnight = "(date_trunc('day', now() at time zone 'America/Indiana/Indianapolis') at time zone 'America/Indiana/Indianapolis')"
  await call('old', `${midnight} - interval '1 minute'`)
  await call('today-1', `${midnight} + interval '1 millisecond'`)
  await call('today-2', "now() + interval '0.123456 second'") // microseconds, like the database default
  await sql.query("insert into receptionist_callbacks(call_id) values('old')")
  assert.equal(await newCalls(sql, 'alex'), 2, 'before the first look: today only')
  assert.deepEqual(await markCallsSeen(sql, 'alex', 'today-2'), { new_calls: 0 })
  assert.equal(await newCalls(sql, 'alex'), 0, 'every device of the account asks the same table')
  assert.equal(await newCalls(sql, 'another'), 2, 'another user keeps their own number')
  await call('next-1', "now() + interval '2 minutes'")
  await call('next-2', "now() + interval '3 minutes'")
  assert.equal(await newCalls(sql, 'alex'), 2)
  assert.deepEqual(await markCallsSeen(sql, 'alex', 'next-1'), { new_calls: 1 }, 'a call that was not on the page stays new')
  assert.deepEqual(await markCallsSeen(sql, 'alex', 'old'), { new_calls: 1 }, 'an older page never moves it back')
  assert.deepEqual(await markCallsSeen(sql, 'alex', 'unknown'), { new_calls: 1 })
  await sql.query("delete from receptionist_calls where id='next-1'")
  assert.equal(await newCalls(sql, 'alex'), 1, 'deleting a seen call changes nothing')
  assert.deepEqual(await markCallsSeen(sql, 'alex', 'next-2'), { new_calls: 0 })
  await sql.query("update receptionist_calls set started_at=started_at-interval '1 day'")
  await sql.query("update receptionist_calls_seen set seen_at=seen_at-interval '1 day'")
  assert.equal(await newCalls(sql, 'alex'), 0, 'nothing comes back after midnight')
  assert.equal((await sql.query("select count(*)::int as n from receptionist_callbacks where status='pending'"))[0].n, 1, 'call backs are not touched')
  for (const bad of [undefined, '', 5, 'x'.repeat(201)]) await assert.rejects(markCallsSeen(sql, 'alex', bad), ReceptionistError)
})

test('the live patch changes two places only', () => {
  const live = `class ReceptionistError extends Error {}\n${edits[0][0]}\n const path2 = "", sql = {}, actor = "";\n if (path2 === "/stats") {\n const stats = {};\n ${edits[1][0]}\n }\n}`
  const patched = applyPatch(live)
  new Function(patched)
  assert.throws(() => applyPatch(patched), /already/)
  assert.throws(() => applyPatch('something else'), /exactly once/)
})
