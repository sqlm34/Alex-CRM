import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import ts from 'typescript'

const source = readFileSync(new URL('../worker/statisticsStorage.ts', import.meta.url), 'utf8')
const storage = {}
new Function('exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(storage)

test('paid parts drill-down matches the persisted monthly cash metric and returns only display fields', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create table jobs(id text primary key, service_date date, status text, invoice numeric,
      finance_items jsonb default '[]', payments jsonb default '[]', booking_source text, booking_source_detail text, phone text, created_at timestamptz not null default now());
      create table parts_receipts(id text primary key, job_id text references jobs(id), status text,
        data jsonb, deleted_at timestamptz, inventory_usage_id uuid);
      insert into jobs(id,service_date,status,invoice) values ('linked-job','2026-12-04','complete',325);`)
    await db.transaction(async tx => {
      for (const statement of storage.statisticsSchemaStatements) await tx.exec(statement)
    })
    const sql = {query: async (text, args) => (await db.query(text, args)).rows}
    const insert = (id, {job = 'linked-job', status = 'confirmed', deleted = null, stock = null, date = '2026-11-20',
      currency = 'USD', totalCents = 321, fields = {}} = {}) => db.query(
      'insert into parts_receipts values ($1,$2,$3,$4,$5,$6)',
      [id, job, status, {date, currency, totalCents, supplier:'Supplier', ...fields}, deleted, stock])
    await insert('partial', { date:'2026-11-30', totalCents:5000, fields:{
      expenseCents:1250, photoKey:'private-not-returned', items:[
        {description:'Pump', partNumber:'P-1', quantity:2, amountCents:4000, internalNote:'private-not-returned'},
      ],
    } })
    await insert('unlinked', { job:null, date:'2026-11-01', totalCents:975, fields:{items:{legacy:true}} })
    await insert('zero', { totalCents:1000, fields:{expenseCents:0} })
    await insert('prior', { date:'2026-10-31' })
    await insert('next', { date:'2026-12-01' })
    await insert('stock-only', { stock:'00000000-0000-0000-0000-000000000001' })
    await insert('draft', { status:'draft' })
    await insert('voided', { status:'voided' })
    await insert('deleted', { deleted:'2026-11-22T00:00:00Z' })
    await insert('foreign-currency', { currency:'CAD' })
    await insert('invalid-date', { date:'2026-11-31' })

    const drilldown = await storage.readStatisticsPartPurchases(sql, '2026-11')
    assert.equal(drilldown.month, '2026-11')
    assert.deepEqual(drilldown.purchases, [
      { id:'partial', jobId:'linked-job', date:'2026-11-30', supplier:'Supplier', countedCents:1250, receiptCents:5000,
        items:[{description:'Pump',partNumber:'P-1',quantity:2,amountCents:4000}] },
      { id:'zero', jobId:'linked-job', date:'2026-11-20', supplier:'Supplier', countedCents:0, receiptCents:1000, items:[] },
      { id:'unlinked', jobId:null, date:'2026-11-01', supplier:'Supplier', countedCents:975, receiptCents:975, items:[] },
    ])
    const sum = drilldown.purchases.reduce((total, row) => total + row.countedCents, 0)
    const [report] = await sql.query('select report from crm_monthly_statistics where month=$1', ['2026-11-01'])
    assert.equal(sum, 2225)
    assert.equal(sum, report.report.receivedParts)
    await assert.rejects(storage.readStatisticsPartPurchases(sql, '2026-13'), /Invalid statistics month/)
  } finally {
    await db.close()
  }
})
