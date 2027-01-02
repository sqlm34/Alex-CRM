import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import ts from 'typescript'

function load(name) {
  const module = {}
  const source = readFileSync(new URL(`../worker/${name}.ts`, import.meta.url), 'utf8')
  new Function('exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(module)
  return module
}
const { readClosedOrderProfit } = load('closedOrderProfit')
const { statisticsSchemaStatements } = load('statisticsStorage')

test('closed-order profit uses latest Indianapolis Done, net receipts and all confirmed costs without writes', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create schema nestwise_integration;
      create table nestwise_integration.changes(job_id text, source_kind text, before_data jsonb, after_data jsonb, created_at timestamptz);
      create table jobs(id text primary key, customer text, service_date date, status text, invoice numeric,
        finance_items jsonb default '[]', payments jsonb default '[]', booking_source text, booking_source_detail text, phone text, created_at timestamptz not null default now());
      create table parts_receipts(id text primary key, job_id text references jobs(id), status text,
        data jsonb, deleted_at timestamptz, inventory_usage_id uuid);
      insert into jobs(id,customer,service_date,status,invoice,payments) values
        ('a','A','2025-11-30','complete',630,'[
          {"amount":395,"status":"voided","voidedAt":"2025-12-03T13:00Z"},
          {"amount":235,"status":"succeeded","createdAt":"2025-12-02T18:00:00Z"},
          {"amount":99,"status":"pending"},
          {"amount":7,"status":"refunded"}
        ]'),
        ('open','Open','2025-12-01','scheduled',41,'[]'),
        ('later','Later','2025-12-01','complete',41,'[]'),
        ('legacy','Legacy','2025-12-01','complete',41,'[]'),
        ('nov','November','2025-12-01','complete',41,'[]'),
        ('test','Real name','2025-12-01','complete',41,'[]');
      update jobs set phone='(463) 248-8429' where id='test';
      insert into nestwise_integration.changes values
        ('test','job','{"status":"scheduled"}','{"status":"complete"}','2025-12-03 05:00Z'),
        ('a','job','{"status":"scheduled"}','{"status":"complete"}','2025-12-01 04:59Z'),
        ('a','job','{"status":"scheduled"}','{"status":"complete"}','2025-12-03 05:00Z'),
        ('a','job','{"status":"complete"}','{"status":"complete"}','2025-12-04 05:00Z'),
        ('open','job','{"status":"scheduled"}','{"status":"complete"}','2025-12-03 05:00Z'),
        ('later','job','{"status":"scheduled"}','{"status":"complete"}','2025-12-03 05:00Z'),
        ('later','job','{"status":"scheduled"}','{"status":"complete"}','2026-01-01 05:00Z'),
        ('nov','job','{"status":"scheduled"}','{"status":"complete"}','2025-12-01 04:59Z');
      insert into parts_receipts values
        ('dated','a','confirmed','{"currency":"USD","date":"2025-12-02","expenseCents":16000}',null,null),
        ('undated','a','confirmed','{"date":"","totalCents":1800}',null,null),
        ('stock','a','confirmed','{"currency":"USD","date":"2025-12-02","expenseCents":3757}',null,'00000000-0000-0000-0000-000000000001'),
        ('draft','a','draft','{"expenseCents":90000}',null,null),
        ('voided','a','voided','{"expenseCents":90000}',null,null),
        ('deleted','a','confirmed','{"expenseCents":90000}','2025-12-02',null);
    `)
    await db.transaction(async tx => {
      for (const statement of statisticsSchemaStatements) await tx.exec(statement)
    })
    const snapshot = async () => (await db.query(`select
      (select jsonb_agg(to_jsonb(j) order by j.id) from jobs j) jobs,
      (select jsonb_agg(to_jsonb(r) order by r.id) from parts_receipts r) receipts,
      (select jsonb_agg(to_jsonb(s) order by s.month) from crm_monthly_statistics s) cash,
      (select count(*) from nestwise_integration.changes) events`)).rows
    const before = await snapshot()
    const sql = { query: async (query, args) => (await db.query(query, args)).rows }
    const report = await readClosedOrderProfit(sql, '2025-12')
    assert.deepEqual(report.orders, [{id:'a', customer:'A', doneOn:'2025-12-03', invoiceCents:63000,
      receivedCents:23500, partsCents:21557, profitCents:1943, noRecordedParts:false}])
    assert.deepEqual(report.totals, {invoiceCents:63000, receivedCents:23500, partsCents:21557, profitCents:1943})
    assert.deepEqual((await readClosedOrderProfit(sql, '2025-11')).orders.map(x => [x.id, x.doneOn]), [['nov','2025-11-30']])
    assert.deepEqual(await snapshot(), before)
  } finally {
    await db.close()
  }
})
