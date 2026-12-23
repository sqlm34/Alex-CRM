import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createLab, signature } from './fixtures/online-invoice-lab.mjs'

let lab
before(async () => { lab = await createLab({ withNestwise: true }) })
after(async () => { await lab?.close() })

const tokenOf = (link) => link.url.split('#')[1]
async function makeLink(id, amountCents = null) {
  const { status, data } = await lab.api('POST', `jobs/${id}/payment-link`, { amountCents }, lab.token)
  assert.equal(status, 200, JSON.stringify(data))
  return { link: data.link, token: tokenOf(data.link) }
}
const view = async (token) => (await lab.api('GET', `public/invoice/${token}`)).data.invoice
const pay = (token, version, more = {}) => lab.api('POST', `public/invoice/${token}/pay`, { version, signerName: 'Jordan Sample', signature, ...more })
async function payInFull(token) {
  const started = await pay(token, (await view(token)).version)
  assert.ok(started.data.clientSecret, JSON.stringify(started.data))
  lab.stripe.confirm(started.data.clientSecret)
  return (await lab.api('POST', `public/invoice/${token}/complete`)).data.invoice
}

test('client opens the link, signs and pays; the order and the owner know once', async () => {
  await lab.addJob('job-pay')
  const dates = await lab.api('PATCH', 'jobs/job-pay/payment-link', { invoiceDate: '2026-12-23', dueDate: '2026-12-30' }, lab.token)
  assert.deepEqual(dates.data.dates, { invoiceDate: '2026-12-23', dueDate: '2026-12-30' })
  const { link, token } = await makeLink('job-pay')
  assert.match(link.url, /^https:\/\/aleksappliancerepair\.com\/pay\/#[A-Za-z0-9_-]{24}$/)

  const invoice = await view(token)
  assert.equal(invoice.status, 'payable')
  assert.equal(invoice.dueCents, 44500)
  assert.equal(invoice.dueDate, '2026-12-30')
  assert.equal(invoice.publishableKey, 'pk_test_synthetic')
  assert.match(invoice.agreement, /\$445\.00/)
  // The page never receives contact details, internal ids or the secret key.
  assert.doesNotMatch(JSON.stringify(invoice), /317|Sample St|client@|job-pay|sk_test/)

  const started = await pay(token, invoice.version)
  assert.equal(started.status, 200)
  const request = lab.stripe.calls.find((call) => call.path === '/v1/payment_intents')
  assert.equal(request.body.amount, '44500')
  assert.equal(request.body['allowed_payment_method_types[]'], 'card')
  assert.equal(request.body.receipt_email, 'client@example.invalid')
  assert.equal(request.version, '2026-07-29.dahlia')

  lab.stripe.confirm(started.data.clientSecret)
  const paid = (await lab.api('POST', `public/invoice/${token}/complete`)).data.invoice
  assert.equal(paid.status, 'paid')
  assert.equal(paid.payment.amountCents, 44500)

  // Stripe's webhook, a second webhook and the cron all arrive afterwards.
  const [attempt] = await lab.attempts('job-pay')
  for (let i = 0; i < 2; i += 1) assert.equal((await lab.webhook('payment_intent.succeeded', attempt.stripe_payment_intent_id)).status, 200)
  await lab.cron()
  const job = await lab.job('job-pay')
  assert.equal(job.payments.length, 1)
  assert.equal(job.payments[0].amount, 445)
  assert.equal(job.payments[0].method, 'Card online')
  assert.equal(job.payments[0].source, 'stripe_terminal')
  assert.equal(job.paid, true)
  assert.equal(attempt.internal_status, 'recorded')
  assert.equal(attempt.card_brand, 'visa')
  const notices = lab.emails.filter((email) => /Paid online \$445\.00/.test(email.subject))
  assert.equal(notices.length, 1)
  assert.deepEqual([notices[0].to].flat(), ['owner@example.invalid'])

  const staff = (await lab.api('GET', 'jobs/job-pay/payment-link', undefined, lab.token)).data.link
  assert.equal(staff.status, 'paid')
  assert.equal(staff.signature.signerName, 'Jordan Sample')
  assert.deepEqual(staff.signature.strokes, signature)
  const [saved] = (await lab.db.query('select * from invoice_payment_signatures where job_id = $1', ['job-pay'])).rows
  assert.equal(saved.invoice_snapshot.dueCents, 44500)
  assert.equal(saved.ip_address, '203.0.113.7')
  assert.match(saved.agreement, /charge my card \$445\.00/)

  assert.equal((await pay(token, invoice.version)).data.invoice.status, 'paid')
})

test('an online payment becomes income in Nestwise exactly once', async () => {
  await lab.db.exec(`update nestwise_integration.configuration set capture_enabled = true`)
  const columns = (await lab.db.query(`select column_name from information_schema.columns where table_schema='nestwise_integration' and table_name='configuration'`)).rows.map((row) => row.column_name)
  for (const column of ['done_or_parts_enabled', 'received_payments_enabled']) {
    if (columns.includes(column)) await lab.db.exec(`update nestwise_integration.configuration set ${column} = true`)
  }
  await lab.addJob('job-nestwise')
  const { token } = await makeLink('job-nestwise')
  assert.equal((await payInFull(token)).status, 'paid')
  for (let i = 0; i < 4; i += 1) await lab.db.query('select nestwise_integration.process_changes(50)')
  const events = (await lab.db.query('select body::jsonb as body from nestwise_integration.outbox where job_id = $1', ['job-nestwise'])).rows
  const income = events.filter(({ body }) => body.type === 'job.payment_recorded')
  assert.equal(income.length, 1, JSON.stringify(events))
  assert.equal(Number(income[0].body.amount_cents), 44500)
  await lab.db.exec(`update nestwise_integration.configuration set capture_enabled = false`)
})

test('a deposit takes only its amount and leaves the rest to pay', async () => {
  await lab.addJob('job-deposit')
  const { token } = await makeLink('job-deposit', 19500)
  const invoice = await view(token)
  assert.equal(invoice.dueCents, 19500)
  assert.equal(invoice.deposit, true)
  assert.equal((await payInFull(token)).status, 'paid')
  const job = await lab.job('job-deposit')
  assert.equal(job.paid, false)
  const next = await makeLink('job-deposit')
  assert.notEqual(next.token, token)
  assert.equal((await view(next.token)).dueCents, 25000)
  assert.equal((await view(token)).status, 'paid')
})

test('two phones and a double tap share one charge', async () => {
  await lab.addJob('job-double')
  const { token } = await makeLink('job-double')
  const { version } = await view(token)
  const results = await Promise.all([pay(token, version), pay(token, version), pay(token, version)])
  const secrets = new Set(results.map((result) => result.data.clientSecret).filter(Boolean))
  assert.equal(secrets.size, 1, JSON.stringify(results.map((result) => result.data)))
  const [secret] = secrets
  assert.deepEqual(lab.stripe.confirm(secret), {})
  assert.ok(lab.stripe.confirm(secret).error)
  await lab.api('POST', `public/invoice/${token}/complete`)
  assert.equal((await lab.job('job-double')).payments.length, 1)
  assert.equal((await lab.attempts('job-double')).length, 1)
})

test('a declined card can be tried again and is charged once', async () => {
  await lab.addJob('job-declined')
  const { token } = await makeLink('job-declined')
  const { version } = await view(token)
  const first = await pay(token, version)
  assert.ok(lab.stripe.confirm(first.data.clientSecret, 'requires_payment_method').error)
  const second = await pay(token, version)
  assert.equal(second.data.clientSecret, first.data.clientSecret)
  lab.stripe.confirm(second.data.clientSecret)
  assert.equal((await lab.api('POST', `public/invoice/${token}/complete`)).data.invoice.status, 'paid')
  assert.equal((await lab.job('job-declined')).payments.length, 1)
})

test('a changed invoice must be reviewed before the card is charged', async () => {
  await lab.addJob('job-changed')
  const { token } = await makeLink('job-changed')
  const old = await view(token)
  const started = await pay(token, old.version)
  await lab.db.query(`update jobs set invoice = 500, finance_items = '[{"id":"item-0","label":"Labor","quantity":1,"unitPriceCents":50000,"lineTotalCents":50000,"amount":500}]' where id = 'job-changed'`)
  const again = await pay(token, old.version)
  assert.equal(again.data.changed, true)
  assert.equal(again.data.clientSecret, undefined)
  assert.equal(again.data.invoice.dueCents, 50000)
  const fresh = await pay(token, again.data.invoice.version)
  assert.ok(fresh.data.clientSecret)
  assert.notEqual(fresh.data.clientSecret, started.data.clientSecret)
  assert.ok(lab.stripe.confirm(started.data.clientSecret).error, 'the old amount can no longer be charged')
})

test('a new link switches the old one off, its open payment included', async () => {
  await lab.addJob('job-replaced')
  const first = await makeLink('job-replaced')
  assert.equal((await makeLink('job-replaced')).token, first.token, 'sending again keeps the same link')
  const started = await pay(first.token, (await view(first.token)).version)
  const second = await makeLink('job-replaced', 10000)
  assert.notEqual(second.token, first.token)
  assert.deepEqual(await view(first.token), { status: 'replaced' })
  assert.ok(lab.stripe.confirm(started.data.clientSecret).error)
  assert.equal((await pay(first.token, 'any')).data.clientSecret, undefined)
  const off = await lab.api('DELETE', 'jobs/job-replaced/payment-link', undefined, lab.token)
  assert.equal(off.data.link, null)
  assert.deepEqual(await view(second.token), { status: 'replaced' })
})

test('cash is accepted while an abandoned payment page is still open', async () => {
  await lab.addJob('job-cash')
  const { token } = await makeLink('job-cash')
  const started = await pay(token, (await view(token)).version)
  const cash = await lab.api('POST', 'jobs/job-cash/payments/offline', {
    amountCents: 44500, method: 'cash', paymentDate: '2026-01-05', idempotencyKey: 'synthetic-cash-0001',
  }, lab.token)
  assert.equal(cash.status, 201, JSON.stringify(cash.data))
  assert.ok(lab.stripe.confirm(started.data.clientSecret).error)
  assert.equal((await view(token)).status, 'nothing_due')
  assert.equal((await lab.job('job-cash')).payments.length, 1)
})

test('cash is refused when the client has just paid online', async () => {
  await lab.addJob('job-race')
  const { token } = await makeLink('job-race')
  const started = await pay(token, (await view(token)).version)
  lab.stripe.confirm(started.data.clientSecret)
  const cash = await lab.api('POST', 'jobs/job-race/payments/offline', {
    amountCents: 44500, method: 'cash', paymentDate: '2026-01-05', idempotencyKey: 'synthetic-cash-0002',
  }, lab.token)
  assert.equal(cash.status, 409, JSON.stringify(cash.data))
  const job = await lab.job('job-race')
  assert.equal(job.payments.length, 1)
  assert.equal(job.payments[0].method, 'Card online')
})

test('Tap to Pay and online payment never run together', async () => {
  await lab.addJob('job-tap')
  const { token } = await makeLink('job-tap')
  const started = await pay(token, (await view(token)).version)
  const tap = await lab.api('POST', 'stripe/terminal/attempts', { jobId: 'job-tap', amountCents: 44500, currency: 'usd', idempotencyKey: 'synthetic-tap-0001' }, lab.token)
  assert.equal(tap.status, 201, JSON.stringify(tap.data))
  assert.ok(lab.stripe.confirm(started.data.clientSecret).error)
  const online = await pay(token, (await view(token)).version)
  assert.equal(online.status, 409)
  assert.match(online.data.error, /already in progress/)
})

test('money that no longer fits the order is flagged, not lost', async () => {
  await lab.addJob('job-review')
  const { token } = await makeLink('job-review')
  const started = await pay(token, (await view(token)).version)
  await lab.db.query(`update jobs set invoice = 100, finance_items = '[{"id":"item-0","label":"Labor","quantity":1,"unitPriceCents":10000,"lineTotalCents":10000,"amount":100}]' where id = 'job-review'`)
  lab.stripe.confirm(started.data.clientSecret)
  assert.equal((await lab.api('POST', `public/invoice/${token}/complete`)).data.invoice.status, 'paid')
  const staff = (await lab.api('GET', 'jobs/job-review/payment-link', undefined, lab.token)).data.link
  assert.equal(staff.needsReview, true)
  assert.equal((await lab.job('job-review')).payments.length, 0)
  assert.equal(lab.emails.filter((email) => /Check online payment/.test(email.subject)).length, 1)
})

test('the cron records a payment nobody reported and frees abandoned ones', async () => {
  await lab.addJob('job-lost')
  await lab.addJob('job-left')
  const lost = await makeLink('job-lost')
  const left = await makeLink('job-left')
  lab.stripe.confirm((await pay(lost.token, (await view(lost.token)).version)).data.clientSecret)
  await pay(left.token, (await view(left.token)).version)
  await lab.cron()
  assert.equal((await lab.job('job-lost')).payments.length, 0, 'a fresh attempt is left alone')
  await lab.db.query(`update stripe_payment_attempts set updated_at = now() - interval '1 hour' where job_id in ('job-lost', 'job-left')`)
  await lab.cron()
  assert.equal((await lab.job('job-lost')).payments.length, 1)
  assert.equal((await lab.attempts('job-left'))[0].internal_status, 'canceled')
  assert.equal((await view(left.token)).status, 'payable')
})

test('a bad request never reaches Stripe', async () => {
  await lab.addJob('job-bad')
  const { token } = await makeLink('job-bad')
  const { version } = await view(token)
  const before = lab.stripe.calls.length
  assert.equal((await pay(token, version, { signature: [] })).status, 400)
  assert.equal((await pay(token, version, { signature: [[[10, 10]]] })).status, 400)
  assert.equal((await pay(token, version, { signature: [[[10, 10], [5000, 10]]] })).status, 400)
  assert.equal((await pay(token, version, { signerName: ' ' })).status, 400)
  assert.equal((await pay(token, 'stale')).data.changed, true)
  assert.equal((await lab.api('GET', `public/invoice/${'A'.repeat(24)}`)).status, 404)
  assert.equal((await lab.api('GET', 'public/invoice/short')).status, 404)
  assert.equal(lab.stripe.calls.length, before)
})

test('a Stripe failure tells the client nothing internal and can be retried', async () => {
  await lab.addJob('job-fail')
  const { token } = await makeLink('job-fail')
  const { version } = await view(token)
  lab.stripe.fail('Invalid API Key provided: sk_test_synthetic')
  const failed = await pay(token, version)
  assert.equal(failed.status, 502)
  assert.match(failed.data.error, /was not charged/)
  assert.doesNotMatch(failed.data.error, /API|sk_/)
  assert.ok((await pay(token, version)).data.clientSecret)
})

test('closed links show nothing about the order', async () => {
  await lab.addJob('job-closed')
  const { token } = await makeLink('job-closed')
  await lab.db.query(`update invoice_payment_links set expires_at = now() - interval '1 day' where job_id = 'job-closed'`)
  assert.deepEqual(await view(token), { status: 'expired' })
  const fresh = await makeLink('job-closed')
  await lab.db.query(`update jobs set status = 'canceled' where id = 'job-closed'`)
  assert.deepEqual(await view(fresh.token), { status: 'canceled' })
})

test('staff routes need a session, a valid amount and valid dates', async () => {
  await lab.addJob('job-staff')
  assert.equal((await lab.api('GET', 'jobs/job-staff/payment-link')).status, 401)
  assert.equal((await lab.api('POST', 'jobs/job-staff/payment-link', { amountCents: null })).status, 401)
  assert.equal((await lab.api('POST', 'jobs/job-staff/payment-link', { amountCents: 49 }, lab.token)).status, 400)
  assert.equal((await lab.api('POST', 'jobs/job-staff/payment-link', { amountCents: 44501 }, lab.token)).status, 409)
  assert.equal((await lab.api('PATCH', 'jobs/job-staff/payment-link', { invoiceDate: '2026-02-31', dueDate: '2026-03-01' }, lab.token)).status, 400)
  assert.equal((await lab.api('PATCH', 'jobs/job-staff/payment-link', { invoiceDate: '2026-12-23', dueDate: '2026-12-01' }, lab.token)).status, 400)
})

test('the email carries the payment button and the PDF invoice', async () => {
  await lab.addJob('job-email', { customer: 'Jordan <b>Sample</b>' })
  const { link } = await makeLink('job-email', 19500)
  const sent = await lab.api('POST', 'jobs/job-email/payment-link/email', {}, lab.token)
  assert.equal(sent.status, 200, JSON.stringify(sent.data))
  assert.equal(sent.data.email, 'client@example.invalid')
  assert.ok(sent.data.link.emailedAt)
  const email = lab.emails.at(-1)
  assert.equal(email.to, 'client@example.invalid')
  assert.ok(email.html.includes(`href="${link.url}"`))
  assert.match(email.html, /Pay \$195\.00 online/)
  assert.doesNotMatch(email.html, /<b>Sample/)
  assert.equal(Buffer.from(email.attachments[0].content, 'base64').subarray(0, 5).toString(), '%PDF-')
})

test('the feature stays off without its switch or with mismatched Stripe keys', async () => {
  await lab.addJob('job-off')
  const { token } = await makeLink('job-off')
  for (const change of [
    { ONLINE_INVOICE_PAYMENTS_ENABLED: undefined }, { ONLINE_INVOICE_PAYMENTS_ENABLED: 'TRUE' },
    { STRIPE_PUBLISHABLE_KEY: '' }, { STRIPE_PUBLISHABLE_KEY: 'pk_live_synthetic' },
  ]) {
    const saved = { ...lab.env }
    Object.assign(lab.env, change)
    try {
      assert.equal((await lab.api('GET', 'jobs/job-off/payment-link', undefined, lab.token)).data.enabled, false)
      assert.equal((await lab.api('POST', 'jobs/job-off/payment-link', {}, lab.token)).status, 503)
      assert.equal((await lab.api('GET', `public/invoice/${token}`)).status, 503)
    } finally {
      Object.assign(lab.env, saved)
    }
  }
})
