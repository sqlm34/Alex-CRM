// Paid, Part paid and Refund on the lines of an order: node --test scripts/line-payments.test.mjs   (APPROVAL_WORKER=<bundle> runs it on a patched server bundle)
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import { createLab } from './fixtures/approval-lab.mjs'
import { linesForAmount, lineStates, shareAmong } from '../shared/linePayments.ts'

let lab
before(async () => { lab = await createLab() })
after(async () => { await lab?.close() })
const pump = { id: 'pump-1', label: 'Drain pump', cents: 16500 }, labor = { id: 'labor-1', label: 'Labor', cents: 17500 }
const says = (work, payments, saved, balance) => Object.values(lineStates(work, payments, saved, balance)).map(({ paid, left, refunded }) => [paid, left, refunded])
const kept = (lines, returned = []) => ({ lines, returned })

test('a line is paid only where that is certain', () => {
  const zelle = { id: 'a', cents: 16500, status: 'succeeded' }
  assert.deepEqual(says([pump, labor], [zelle], kept({ a: [pump] }), 17500), [[16500, 0, 0], [0, 17500, 0]])
  assert.deepEqual(says([pump, labor], [zelle], kept({}), 17500), [[0, 16500, 0], [0, 17500, 0]], 'the same amount as a line proves nothing')
  assert.deepEqual(says([pump, labor], [zelle], null, 17500), [[0, 16500, 0], [0, 17500, 0]], 'an older server')
  assert.deepEqual(says([pump, labor], [{ id: 'b', cents: 34000 }], null, 0), [[16500, 0, 0], [17500, 0, 0]], 'the whole order is paid')
  assert.deepEqual(says([labor], [{ id: 'b', cents: 5000 }], null, 12500), [[5000, 12500, 0]], 'an order with one line')
  assert.deepEqual(says([{ ...pump, cents: 19000 }, labor], [zelle], kept({ a: [pump] }), 20000), [[16500, 2500, 0], [0, 17500, 0]], 'the price went up after the payment')
  assert.deepEqual(says([{ ...pump, cents: 15000 }, labor], [zelle], kept({ a: [pump] }), 16000), [[15000, 0, 0], [0, 17500, 0]], 'the price went down')
  assert.deepEqual(says([pump, { ...labor, cents: 0 }], [{ id: 'b', cents: 16500 }], null, 0), [[16500, 0, 0], [0, 0, 0]], 'a line for $0.00 says nothing')
  for (const status of ['voided', 'failed', 'processing']) assert.deepEqual(says([pump, labor], [{ ...zelle, status }], kept({ a: [pump] }), 34000), [[0, 16500, 0], [0, 17500, 0]], status)
})

test('a refund is money that went back, not a voided entry', () => {
  const gone = { id: 'a', cents: 34000, status: 'voided', voidedAt: '2026-12-30' }, again = { id: 'b', cents: 17500, status: 'succeeded' }
  const lines = { a: [pump, labor], b: [labor] }
  assert.deepEqual(says([pump, labor], [gone], kept(lines, ['a']), 34000), [[0, 16500, 16500], [0, 17500, 17500]])
  assert.deepEqual(says([pump, labor], [gone], kept(lines), 34000), [[0, 16500, 0], [0, 17500, 0]])
  assert.deepEqual(says([pump, labor], [gone, again], kept(lines, ['a']), 16500), [[0, 16500, 16500], [17500, 0, 0]], 'the parts money went back, the labor is paid')
  assert.deepEqual(says([pump, labor], [gone], kept({}, ['a']), 34000), [[0, 16500, 0], [0, 17500, 0]], 'not known for which lines')
  assert.deepEqual(says([pump, labor], [{ id: 'c', cents: 16500, status: 'refunded' }], kept({ c: [pump] }), 34000)[0], [0, 16500, 16500])
  assert.deepEqual(says([pump, labor], [{ ...gone, cents: 16500 }, { ...gone, id: 'c', cents: 16500 }], kept({ a: [pump], c: [pump] }, ['a', 'c']), 34000)[0], [0, 16500, 16500], 'twice paid and returned is not more than the line')
})

test('a typed amount means a line only when it can mean nothing else', () => {
  const open = [{ id: 'pump-1', label: 'Drain pump', left: 16500 }, { id: 'labor-1', label: 'Labor', left: 17500 }]
  assert.deepEqual([linesForAmount(16500, open), linesForAmount(34000, open), linesForAmount(10000, open), linesForAmount(0, open), linesForAmount(100, open.slice(1))], [['pump-1'], ['pump-1', 'labor-1'], [], [], ['labor-1']])
  assert.deepEqual(linesForAmount(16500, [open[0], { ...open[1], left: 16500 }, { id: 'x', left: 1 }]), [], 'two lines with one price')
  assert.deepEqual(shareAmong(['labor-1', 'pump-1'], 20000, open), [{ ...labor }, { ...pump, cents: 2500 }])
  assert.deepEqual(shareAmong(['gone'], 20000, open), [])
})

const lines = async (id, token = lab.token) => (await lab.api('GET', `jobs/${id}/payment-lines`, undefined, token)).data
const save = (id, payment, list, token = lab.token) => lab.api('POST', `jobs/${id}/payment-lines`, { payment, lines: list }, token)
const pay = async (id, amountCents) => (await lab.api('POST', `jobs/${id}/payments/offline`, { amountCents, method: 'zelle', paymentDate: '2026-12-30', idempotencyKey: crypto.randomUUID() }, lab.token)).data.payments.at(-1).id
const end = (id, payment, disposition) => lab.api('POST', `jobs/${id}/payments/${payment}/void`, { reason: 'Invented reason', disposition }, lab.token)
const money = async () => JSON.stringify([(await lab.db.query('select * from jobs order by id')).rows, (await lab.db.query('select * from offline_payments order by id')).rows])

test('the lines of a payment are kept beside it, and neither the order nor the payment is touched', async () => {
  await lab.addJob('L-1')
  assert.deepEqual(await lines('L-1'), { lines: {}, returned: [] })
  const payment = await pay('L-1', 16500), before = await money()
  assert.deepEqual((await save('L-1', payment, [{ id: 'item-0', cents: 16500 }])).data, { lines: { [payment]: [{ id: 'item-0', label: 'Drain pump', cents: 16500 }] }, returned: [] })
  assert.deepEqual((await save('L-1', payment, [{ id: 'item-1', cents: 16500 }])).data.lines[payment], [{ id: 'item-1', label: 'Labor', cents: 16500 }], 'chosen again')
  assert.deepEqual((await save('L-1', payment, [])).data.lines, {})
  await save('L-1', payment, [{ id: 'item-0', cents: 16500 }])
  assert.equal(await money(), before)
  assert.deepEqual(lab.blocked, [])

  assert.equal((await end('L-1', payment, 'returned')).status, 200)
  assert.deepEqual(await lines('L-1'), { lines: { [payment]: [{ id: 'item-0', label: 'Drain pump', cents: 16500 }] }, returned: [payment] })
  for (const kind of ['entry_error', undefined]) assert.equal((await end('L-1', await pay('L-1', 500), kind)).status, 200)
  assert.deepEqual((await lines('L-1')).returned, [payment], 'a wrong entry and an unsure one are not refunds')
})

test('wrong lines and strangers are refused', async () => {
  await lab.addJob('L-2')
  await lab.addJob('L-3')
  const payment = await pay('L-2', 17000)
  for (const [list, status] of [
    [undefined, 400], ['x', 400], [[{ id: 'nothing', cents: 100 }], 409], [[{ id: 'item-0', cents: 100 }, { id: 'item-0', cents: 100 }], 409], [[null], 409],
    [[{ id: 'item-0', cents: 16501 }], 400], [[{ id: 'item-0', cents: -5 }], 400], [[{ id: 'item-0', cents: 1.5 }], 400], [[{ id: 'item-0', cents: '100' }], 400],
    [[{ id: 'item-0', cents: 16500 }, { id: 'item-1', cents: 501 }], 400],
  ]) assert.equal((await save('L-2', payment, list)).status, status, JSON.stringify(list))
  assert.equal((await save('L-3', payment, [{ id: 'item-0', cents: 100 }])).status, 404, 'a payment of another order')
  assert.equal((await save('L-9', payment, [])).status, 404)
  assert.equal((await lab.api('GET', 'jobs/L-2/payment-lines')).status, 401)
  assert.equal((await lab.api('PUT', 'jobs/L-2/payment-lines', {}, lab.token)).status, 405)
  assert.deepEqual((await lines('L-2')).lines, {})
  const token = 'invented-technician-session'
  await lab.db.query("insert into users (id, email, name, role) values ('tech', 'tech@example.invalid', 'Lab Technician', 'technician')")
  await lab.db.query("insert into auth_sessions (id, user_id, token_hash, expires_at) values ('tech-session', 'tech', $1, now() + interval '1 hour')", [createHash('sha256').update(token).digest('hex')])
  assert.equal((await save('L-2', payment, [{ id: 'item-0', cents: 100 }], token)).status, 404)
  await lab.db.query("update jobs set created_by_user_id = 'tech' where id = 'L-2'")
  assert.equal((await save('L-2', payment, [{ id: 'item-0', cents: 100 }], token)).status, 200)
})
