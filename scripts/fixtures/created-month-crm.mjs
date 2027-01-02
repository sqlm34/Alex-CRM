import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// STATISTICS_BUNDLE: a Worker bundle as it will be released, in place of the source.
const bundle = process.env.STATISTICS_BUNDLE && readFileSync(process.env.STATISTICS_BUNDLE, 'utf8').match(/\n\/\/ worker\/statisticsStorage\.ts\n[\s\S]*?(?=\n\/\/ (?:worker|shared|src|node_modules)\/)/)[0]
export const load = () => {
  if (bundle) return new Function('__name', `${bundle}\nreturn { ensureStatistics, readStatistics, readStatisticsOrders, readOrdersWithoutReceipts }`)(value => value)
  const exported = {}
  new Function('exports', ts.transpileModule(readFileSync(new URL('../../worker/statisticsStorage.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(exported)
  return exported
}
// The counting before this change (version 6), as it was installed on the live database.
export const before = readFileSync(new URL('../../migrations/2026-11-05_statistics_received.sql', import.meta.url), 'utf8')
const service = (...labels) => JSON.stringify(labels.map(label => ({ label, amount: 100 })))

export async function crm() {
  const db = new PGlite()
  await db.exec(`create table jobs(id text primary key, customer text, appliance text, service_date date, status text, invoice numeric, finance_items jsonb default '[]',
      payments jsonb default '[]', booking_source text, booking_source_detail text, phone text, created_at timestamptz not null default now());
    create table parts_receipts(id text primary key,job_id text references jobs(id),status text,data jsonb,deleted_at timestamptz);
    create table receptionist_calls(provider_call_id text,started_at timestamptz,ended_at timestamptz,job_id text,outcome text);
    create table receptionist_web_sessions(provider_call_id text);`)
  await db.query(`insert into jobs(id,customer,appliance,created_at,service_date,status,invoice,booking_source,finance_items) values
    ('done','A','Washer','2026-12-04T15:00:00Z','2026-12-05','complete',300,'website',$1),
    ('moved','B','Dryer','2026-12-28T16:38:00Z','2027-01-04','scheduled',200,null,$1),
    ('last','C','Oven','2027-01-01T04:59:59.999Z','2027-01-03','scheduled',0,null,$2),
    ('first','D','Fridge','2027-01-01T05:00:00Z','2027-02-02','scheduled',0,'google',$1),
    ('gone','E','Washer','2026-12-28T20:00:00Z','2027-02-07','canceled',0,null,'[]')`, [service('Service call', 'Part'), service('Service call')])
  await db.exec(before)
  const sql = { query: async (text, args) => (await db.query(text, args)).rows, transaction: async queries => { await db.exec('begin'); try { for (const query of queries) await query; await db.exec('commit') } catch (error) { await db.exec('rollback'); throw error } } }
  // The Worker hands its statements over as a list; run in order like the real driver does.
  const lazy = { ...sql, query: (text, args) => { let run; const start = () => run ??= sql.query(text, args); return { then: (...then) => start().then(...then), catch: fn => start().catch(fn) } } }
  return { db, sql: lazy }
}
