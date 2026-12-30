// The client's signature under the diagnosis, the repair and its price: node --test scripts/client-approval.test.mjs
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createLab, signature } from './fixtures/approval-lab.mjs'

let lab
before(async () => { lab = await createLab() })
after(async () => { await lab?.close() })
const diagnosis = 'The drain pump is worn out.\nWater stays in the drum.'
const prepare = async (id, text = diagnosis, first = []) => {
  const answer = await lab.api('POST', `jobs/${id}/approval`, { diagnosis: text, first }, lab.token)
  assert.equal(answer.status, 200, JSON.stringify(answer.data))
  return { ...answer.data, secret: answer.data.open.url.split('#')[1] }
}
const view = async secret => (await lab.api('GET', `public/approval/${secret}`)).data.approval
const sign = (secret, version, more = {}) => lab.api('POST', `public/approval/${secret}/sign`, { version, name: ' Nora  Whitfield ', signature, ...more })
const plan = ({ paidCents, todayCents, laterCents }) => [paidCents, todayCents, laterCents]
const decline = id => lab.api('POST', `jobs/${id}/approval/decline`, undefined, lab.token)
const staff = async id => (await lab.api('GET', `jobs/${id}/approval`, undefined, lab.token)).data

test('the client sees the diagnosis and the price, signs once, and the order keeps exactly what was signed', async () => {
  await lab.addJob('A-1')
  const job = (await lab.db.query("select * from jobs where id = 'A-1'")).rows[0]
  assert.deepEqual(await staff('A-1'), { open: null, signed: [], declined: [], current: false })
  const { open, secret } = await prepare('A-1')
  assert.match(open.url, /^https:\/\/aleksappliancerepair\.com\/sign\/#[a-z0-9]{24}$/)
  const shown = await view(secret)
  assert.equal(shown.status, 'waiting')
  assert.equal(shown.diagnosis, diagnosis)
  assert.deepEqual(shown.items, [{ label: 'Drain pump', quantity: 1, amountCents: 16500 }, { label: 'Labor', quantity: 1, amountCents: 17500 }])
  assert.equal(shown.totalCents, 34000)
  assert.match(shown.agreement, /I agree with the diagnosis and approve the repair .* total of \$340\.00, due when the repair is finished\./)
  assert.doesNotMatch(JSON.stringify(shown), /555-0142|Sample St|client@|A-1|inside note/, 'no contact details, ids or inside notes on the public page')

  assert.ok((await lab.api('POST', 'push-tokens', { token: 'phone-1', platform: 'android' }, lab.token)).status < 300)
  const answer = await sign(secret, shown.version)
  assert.equal(answer.data.approval.status, 'signed')
  assert.equal(answer.data.approval.signerName, 'Nora Whitfield')
  assert.deepEqual(answer.data.approval.strokes, signature)
  assert.equal(lab.pushes.length, 1)
  assert.deepEqual([lab.pushes[0].token, lab.pushes[0].notification.title, lab.pushes[0].notification.body, lab.pushes[0].data.jobId], ['phone-1', 'Client signed', 'Nora Whitfield, $340.00', 'A-1'])

  const kept = await staff('A-1')
  assert.equal(kept.open, null)
  assert.equal(kept.current, true)
  assert.deepEqual([kept.signed[0].signed.totalCents, kept.signed[0].signed.diagnosis, kept.signed[0].signed.phone], [34000, diagnosis, '(317) 555-0142'])
  const [row] = (await lab.db.query("select * from job_approvals where job_id = 'A-1'")).rows
  assert.deepEqual([row.ip_address, row.user_agent, Math.abs(Date.now() - row.signed_at) < 60_000], ['203.0.113.7', 'Lab phone', true])
  assert.deepEqual((await lab.db.query("select * from jobs where id = 'A-1'")).rows[0], job, 'the order itself is not touched')

  // A second tap or a second phone changes nothing.
  const again = await sign(secret, shown.version, { name: 'Somebody Else' })
  assert.equal(again.data.approval.signerName, 'Nora Whitfield')
  assert.equal(lab.pushes.length, 1)
  assert.equal((await view(secret)).status, 'signed')
})

test('a price changed before signing has to be read again; changed after signing, it asks for a new signature and keeps the old one', async () => {
  await lab.addJob('A-2')
  const { secret } = await prepare('A-2')
  const before = await view(secret)
  await lab.price('A-2', [['Drain pump', 16500], ['Labor', 20500]])
  const refused = await sign(secret, before.version)
  assert.equal(refused.data.changed, true)
  assert.equal(refused.data.approval.totalCents, 37000)
  assert.equal((await staff('A-2')).signed.length, 0)
  assert.equal((await sign(secret, refused.data.approval.version)).data.approval.status, 'signed')
  assert.equal((await staff('A-2')).current, true)

  await lab.price('A-2', [['Drain pump', 16500], ['Labor', 20500], ['Hose', 4000]])
  const changed = await staff('A-2')
  assert.deepEqual([changed.current, changed.signed[0].signed.totalCents], [false, 37000])
  assert.equal((await view(secret)).totalCents, 37000, 'the signed page keeps the signed price')
  const next = await prepare('A-2', 'The hose is cracked too.')
  assert.notEqual(next.secret, secret)
  await sign(next.secret, (await view(next.secret)).version)
  const both = await staff('A-2')
  assert.deepEqual([both.current, both.signed.map(entry => entry.signed.totalCents)], [true, [41000, 37000]])
  // Same total, other work: still another repair.
  await lab.price('A-2', [['Control board', 41000]])
  assert.equal((await staff('A-2')).current, false)
})

test('preparing the text again keeps one link and shows the newest diagnosis', async () => {
  await lab.addJob('A-3')
  const first = await prepare('A-3'), old = await view(first.secret)
  const second = await prepare('A-3', 'The pump and the hose are worn out.')
  assert.equal(second.secret, first.secret)
  assert.equal((await view(first.secret)).diagnosis, 'The pump and the hose are worn out.')
  assert.equal((await sign(first.secret, old.version)).data.changed, true)
  await Promise.all([prepare('A-3'), prepare('A-3')])
  assert.equal((await lab.db.query("select count(*)::int n from job_approvals where job_id = 'A-3'")).rows[0].n, 1)
})

test('bad names, empty drawings, wrong links and strangers are refused', async () => {
  await lab.addJob('A-4')
  const { secret } = await prepare('A-4'), { version } = await view(secret)
  assert.equal((await sign(secret, version, { name: ' ' })).status, 400)
  for (const drawing of [undefined, [], [[[1, 1]]], [[[0, 0], [5000, 0]]], [[['a', 1]]], 'x']) assert.equal((await sign(secret, version, { signature: drawing })).status, 400)
  assert.equal((await lab.api('POST', `public/approval/${secret}/sign`, 'not json')).status, 400)
  assert.equal((await lab.api('GET', `public/approval/${'a'.repeat(24)}`)).status, 404)
  assert.equal((await lab.api('GET', 'public/approval/short')).status, 404)
  assert.equal((await lab.api('POST', `public/approval/${secret}`, {})).status, 404)
  assert.equal((await lab.api('GET', 'jobs/A-4/approval')).status, 401)
  assert.equal((await lab.api('POST', 'jobs/A-4/approval', { diagnosis }, 'wrong')).status, 401)
  assert.equal((await lab.api('GET', 'jobs/none/approval', undefined, lab.token)).status, 404)
  assert.equal((await staff('A-4')).signed.length, 0)
})

test('no price, no diagnosis, a canceled order or an old link cannot be signed', async () => {
  await lab.addJob('A-5', [])
  assert.equal((await lab.api('POST', 'jobs/A-5/approval', { diagnosis }, lab.token)).status, 409)
  await lab.price('A-5', [['Service call', 8900]])
  assert.equal((await lab.api('POST', 'jobs/A-5/approval', { diagnosis: ' ' }, lab.token)).status, 400)
  const { secret } = await prepare('A-5'), { version } = await view(secret)
  await lab.db.query("update job_approvals set expires_at = now() - interval '1 minute' where job_id = 'A-5'")
  assert.deepEqual(await view(secret), { status: 'expired' })
  assert.equal((await sign(secret, version)).data.approval.status, 'expired')
  assert.equal((await staff('A-5')).open.status, 'expired')
  assert.equal((await prepare('A-5')).open.status, 'waiting')
  await lab.db.query("update jobs set status = 'canceled' where id = 'A-5'")
  assert.deepEqual(await view(secret), { status: 'closed' })
  assert.equal((await sign(secret, version)).data.approval.status, 'closed')
  assert.equal((await lab.api('POST', 'jobs/A-5/approval', { diagnosis }, lab.token)).status, 409)
})

test('an order with only a total, an old one, shows that total', async () => {
  await lab.addJob('A-6', [])
  await lab.db.query("update jobs set invoice = 215.5 where id = 'A-6'")
  const { secret } = await prepare('A-6')
  assert.deepEqual((({ items, totalCents }) => ({ items, totalCents }))(await view(secret)), { items: [{ label: 'Service', quantity: 1, amountCents: 21550 }], totalCents: 21550 })
})

test('one signature holds both payments: the part today, the rest when the repair is finished', async () => {
  await lab.addJob('P-1')
  const { open, secret } = await prepare('P-1', diagnosis, ['item-0'])
  assert.deepEqual(open.first, ['item-0'])
  const shown = await view(secret)
  assert.deepEqual(plan(shown), [0, 16500, 17500])
  assert.match(shown.agreement, /for a total of \$340\.00: \$165\.00 due today and \$175\.00 due when the repair is finished\.$/)
  // Ticked differently before signing: the client has to read the new split first.
  await prepare('P-1', diagnosis, ['item-0', 'item-1'])
  const refused = await sign(secret, shown.version)
  assert.equal(refused.data.changed, true)
  assert.deepEqual(plan(refused.data.approval), [0, 34000, 0])
  assert.match(refused.data.approval.agreement, /total of \$340\.00, due today\.$/)
  await prepare('P-1', diagnosis, ['item-0'])
  assert.equal((await sign(secret, shown.version)).data.approval.status, 'signed')

  // Taking the agreed money changes nothing in the signature, and the client's page shows what is paid.
  await lab.pay('P-1', 16500)
  assert.equal((await staff('P-1')).current, true)
  const after = await view(secret)
  assert.deepEqual([plan(after), after.paidNowCents], [[0, 16500, 17500], 16500])
  await lab.pay('P-1', 16500, 17500)
  assert.deepEqual([(await view(secret)).paidNowCents, (await staff('P-1')).signed[0].signed.todayCents], [34000, 16500])
})

test('a price changed after the part was paid counts that money, and a payment before signing shows a new page first', async () => {
  await lab.addJob('P-2')
  const first = await prepare('P-2', diagnosis, ['item-0'])
  await sign(first.secret, (await view(first.secret)).version)
  await lab.pay('P-2', 16500)
  await lab.price('P-2', [['Drain pump', 16500], ['Labor', 17500], ['Drain hose', 4500]])
  assert.equal((await staff('P-2')).current, false)
  const next = await prepare('P-2', 'The hose is cracked too.', ['item-0', 'item-2']), shown = await view(next.secret)
  assert.deepEqual(plan(shown), [16500, 4500, 17500])
  assert.match(shown.agreement, /total of \$385\.00: \$165\.00 already paid, \$45\.00 due today and \$175\.00 due when the repair is finished\.$/)
  await lab.pay('P-2', 16500, 4500)
  const refused = await sign(next.secret, shown.version)
  assert.equal(refused.data.changed, true)
  assert.deepEqual(plan(refused.data.approval), [21000, 0, 17500])
  assert.equal((await sign(next.secret, refused.data.approval.version)).data.approval.status, 'signed')
})

test('a declined quote stays saved, its link closes, and an order with money in it is left alone', async () => {
  await lab.addJob('P-3')
  const { secret } = await prepare('P-3', diagnosis, ['item-0'])
  const answer = await decline('P-3')
  assert.equal(answer.status, 200, JSON.stringify(answer.data))
  assert.equal(answer.data.open, null)
  assert.deepEqual([answer.data.declined.length, answer.data.declined[0].totalCents, answer.data.declined[0].quote.map(line => line.label)], [1, 34000, ['Drain pump', 'Labor']])
  assert.deepEqual(await view(secret), { status: 'closed' })
  // Pressed again after a lost answer: still one copy.
  assert.equal((await decline('P-3')).data.declined.length, 1)
  await lab.price('P-3', [['Service call', 8900]])
  await lab.pay('P-3', 8900)
  assert.equal((await decline('P-3')).status, 409)
  // The client calls back a week later: the fee stays paid and the repair is signed anew.
  await lab.price('P-3', [['Service call', 8900], ['Drain pump', 16500], ['Labor', 17500]])
  const later = await prepare('P-3', diagnosis, ['item-0', 'item-1'])
  assert.notEqual(later.secret, secret)
  const shown = await view(later.secret)
  assert.deepEqual([shown.totalCents, ...plan(shown)], [42900, 8900, 16500, 17500])
  await sign(later.secret, shown.version)
  assert.deepEqual((({ signed, declined, current }) => [signed.length, declined.length, current])(await staff('P-3')), [1, 1, true])

  await lab.addJob('P-4')
  assert.equal((await decline('P-4')).data.declined.length, 1, 'also without a text sent before')
  await lab.addJob('P-5', [])
  assert.equal((await decline('P-5')).status, 409)
  assert.equal((await lab.api('POST', 'jobs/P-4/approval/decline')).status, 401)
  assert.equal((await lab.api('GET', 'jobs/P-4/approval/decline', undefined, lab.token)).status, 405)
})

test('the parts money given back and voided: the signature stands, the amounts return, and the order can go down to the visit', async () => {
  await lab.addJob('P-6')
  const { secret } = await prepare('P-6', diagnosis, ['item-0'])
  await sign(secret, (await view(secret)).version)
  const paid = await lab.api('POST', 'jobs/P-6/payments/offline', { amountCents: 16500, method: 'zelle', paymentDate: '2026-12-30', idempotencyKey: crypto.randomUUID() }, lab.token)
  assert.equal(paid.status, 201, JSON.stringify(paid.data))
  assert.equal((await view(secret)).paidNowCents, 16500)
  assert.equal((await decline('P-6')).status, 409)
  const voided = await lab.api('POST', `jobs/P-6/payments/${paid.data.payments[0].id}/void`, { reason: 'Client changed their mind', disposition: 'returned' }, lab.token)
  assert.equal(voided.status, 200, JSON.stringify(voided.data))
  const kept = await staff('P-6')
  assert.deepEqual([kept.current, plan(kept.signed[0].signed), (await view(secret)).paidNowCents], [true, [0, 16500, 17500], 0])
  const after = (await decline('P-6')).data
  assert.deepEqual([after.signed.length, after.declined.length], [1, 1], 'the signed page stays beside the declined quote')
  assert.equal((await view(secret)).status, 'signed')
})
