import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { manualPartExpense } from '../shared/manualPartExpense.ts'
import { receiptCosts } from '../shared/receipts.ts'

const input = { name: ' Drive belt ', partNumber: ' WP123 ', quantity: 3, unitCostCents: 1234 }
test('manual cost uses integer cents and leaves invoice fields unknown', () => {
  const data = manualPartExpense({ ...input, expenseCents: 100, date: '2026-12-02' })
  assert.deepEqual(data.items, [{ description: 'Drive belt', partNumber: 'WP123', quantity: 3, amountCents: 3702 }])
  assert.equal(data.expenseCents, 3702)
  assert.equal(data.supplier, '')
  assert.equal(data.date, '')
  assert.equal(data.taxCents, null)
  assert.equal(receiptCosts([{ status: 'confirmed', data }, { status: 'voided', data }]), 3702)
  for (const invalid of [{ name: ' ' }, { partNumber: '' }, { quantity: 1.5 }, { quantity: 0 }, { unitCostCents: -1 }, { unitCostCents: '1234' }, { unitCostCents: 50000000 }]) {
    assert.throws(() => manualPartExpense({ ...input, ...invalid }))
  }
})

test('manual receipt is a durable job cost, not a cash or stock event; scanned receipts still capture', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create table jobs(id text primary key);
      insert into jobs values ('a'),('b');
      create schema nestwise_integration;
      create table evidence(id text);
      create function nestwise_integration.capture_evidence() returns trigger language plpgsql as $$
      begin insert into public.evidence values (new.id);return new;end $$;`)
    for (const file of ['2026-10-07_parts_receipts.sql', '2026-10-07_receipt_discard.sql']) {
      await db.exec(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'))
    }
    await db.exec(`create trigger nestwise_capture_parts after insert or update on public.parts_receipts
      for each row execute function nestwise_integration.capture_evidence('parts_receipt');`)
    await db.exec(await readFile(new URL('../migrations/2026-12-02_manual_part_costs.sql', import.meta.url), 'utf8'))
    const add = (job, attachment) => db.query('select id,attachment_id,status from crm_add_manual_part_cost($1,$2,$3,$4,$5)', ['one', job, attachment, JSON.stringify(manualPartExpense(input)), 'owner'])
    assert.deepEqual((await add('a', 'photo-a')).rows, [{ id: 'one', attachment_id: 'photo-a', status: 'confirmed' }])
    assert.deepEqual((await add('a', 'photo-a')).rows, [])
    assert.deepEqual((await add('b', '')).rows, [])
    const summary = await db.query("select sum((data->>'expenseCents')::int)::int as cents from parts_receipts where job_id='a' and status='confirmed'")
    assert.deepEqual(summary.rows, [{ cents: 3702 }])
    await db.exec("update parts_receipts set status='voided' where id='one'")
    assert.deepEqual((await db.query('select * from evidence')).rows, [])
    await db.exec("insert into parts_receipts(id,job_id,attachment_id,content_hash,status,created_by) values ('scan','a','photo','scanned','confirmed','owner')")
    assert.deepEqual((await db.query('select * from evidence')).rows, [{ id: 'scan' }])
  } finally { await db.close() }
})

test('paid manual expense keeps the explicitly attested date and supplier document', () => {
  const paidPurchase = { supplier: ' Marcone ', reference: ' invoice-X ', date: '2026-12-07' }
  const expense = manualPartExpense({ ...input, paidPurchase })
  assert.equal(expense.expenseCents, 3702)
  assert.equal(expense.date, '2026-12-07')
  assert.equal(expense.supplier, 'Marcone')
  assert.equal(expense.nestwisePaidReference, 'invoice-X')
  assert.equal(manualPartExpense({ ...input, ...paidPurchase }).nestwisePaidReference, undefined)
  for (const wrong of [{ date: '2026-02-31' }, { date: '' }, { reference: '' }, { supplier: '' }])
    assert.throws(() => manualPartExpense({ ...input, paidPurchase: { ...paidPurchase, ...wrong } }))
})
