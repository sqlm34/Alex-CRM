// Runs the real Worker against an in-memory PostgreSQL and a synthetic Stripe.
// No network, no credentials, no customer data. Keys below only look like keys.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createHmac } from 'node:crypto'
import { build } from 'esbuild'
import { PGlite } from '@electric-sql/pglite'

const root = new URL('../../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

const databaseShim = `
  let db, queue = Promise.resolve();
  export function attach(value) { db = value }
  export class Pool { constructor() { throw Error('Pool access forbidden in this fixture') } }
  const bind = args => args?.map(value => value === undefined ? null : value);
  // Neon runs each call as its own statement; one lock keeps transactions whole.
  const locked = action => { const next = queue.then(action); queue = next.catch(() => undefined); return next };
  export function neon() { return {
    query: (text, args) => locked(async () => (await db.query(text, bind(args))).rows),
    transaction: (callback, options) => locked(async () => {
      const statements = typeof callback === 'function' ? callback({ query: (text, args) => ({ text, args }) }) : callback;
      return db.transaction(async tx => {
        if (options?.isolationLevel) await tx.query('set transaction isolation level ' + options.isolationLevel);
        const results = [];
        for (const { text, args } of statements) results.push((await tx.query(text, bind(args))).rows);
        return results;
      });
    }),
  } }`

let compiled
async function loadWorker() {
  compiled ??= build({
    stdin: {
      contents: "export {default} from './worker/index.ts';export {attach} from '@neondatabase/serverless';",
      resolveDir: fileURLToPath(root), loader: 'ts',
    },
    bundle: true, write: false, platform: 'node', format: 'esm',
    plugins: [{ name: 'disposable-database', setup(b) {
      b.onResolve({ filter: /^@neondatabase\/serverless$/ }, () => ({ path: 'database', namespace: 'fixture' }))
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: databaseShim, loader: 'js' }))
    } }],
  })
  const source = `${(await compiled).outputFiles[0].text}\n//# sourceURL=online-invoice-lab-${Math.random()}.mjs`
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
}

const nestwise = [
  '2026-10-20_nestwise_outbox', '2026-10-20_nestwise_review', '2026-10-20_nestwise_cost_corrections', '2026-10-20_nestwise_lifecycle',
  '2026-10-28_nestwise_inventory_guard', '2026-10-28_nestwise_history_import', '2026-10-30_nestwise_customer_refunds',
  '2026-11-04_nestwise_income_policy', '2026-11-05_nestwise_received_payments',
]

export function fakeStripe() {
  const intents = new Map()
  const keys = new Map()
  const calls = []
  let failNext = ''
  const card = (intent) => ({
    id: `ch_${intent.id}`,
    balance_transaction: { id: `txn_${intent.id}`, fee: Math.round(intent.amount * 0.029) + 30, net: intent.amount - Math.round(intent.amount * 0.029) - 30 },
    payment_method_details: { type: 'card', card: { brand: 'visa', funding: 'credit' } },
  })
  const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Stripe-Version': '2026-07-29.dahlia' } })
  return {
    intents, calls,
    fail: (message) => { failNext = message },
    /** What Stripe's own form does in the client's browser. */
    confirm(clientSecret, status = 'succeeded') {
      const intent = [...intents.values()].find((item) => item.client_secret === clientSecret)
      if (!intent) throw Error('Unknown client secret')
      if (!['requires_payment_method', 'requires_confirmation'].includes(intent.status)) return { error: { message: `This payment is ${intent.status}.` } }
      intent.status = status
      if (status === 'succeeded') intent.latest_charge = card(intent)
      if (status === 'requires_payment_method') {
        intent.last_payment_error = { code: 'card_declined', message: 'Your card was declined.' }
        return { error: { message: 'Your card was declined.' } }
      }
      return {}
    },
    async handle(url, init) {
      const path = url.pathname
      const headers = new Headers(init.headers)
      const body = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : {}
      calls.push({ method: init.method, path, body, version: headers.get('Stripe-Version'), key: headers.get('Idempotency-Key') })
      if (failNext && init.method === 'POST') {
        const message = failNext
        failNext = ''
        return reply({ error: { message } }, 400)
      }
      if (path === '/v1/payment_intents' && init.method === 'POST') {
        const key = headers.get('Idempotency-Key')
        if (keys.has(key)) return reply(intents.get(keys.get(key)))
        const id = `pi_synthetic${intents.size + 1}`
        intents.set(id, {
          id, object: 'payment_intent', client_secret: `${id}_secret_lab`, amount: Number(body.amount), currency: body.currency,
          status: 'requires_payment_method', latest_charge: null, last_payment_error: null,
          metadata: Object.fromEntries(Object.entries(body).filter(([name]) => name.startsWith('metadata[')).map(([name, value]) => [name.slice(9, -1), value])),
        })
        keys.set(key, id)
        return reply(intents.get(id))
      }
      const [, id, action] = path.match(/^\/v1\/payment_intents\/([^/]+)(?:\/(cancel))?$/) || []
      const intent = intents.get(id)
      if (!intent) return reply({ error: { message: 'No such payment_intent' } }, 404)
      if (action === 'cancel') {
        if (['succeeded', 'processing', 'canceled'].includes(intent.status)) return reply({ error: { message: `Cannot cancel: ${intent.status}` } }, 400)
        intent.status = 'canceled'
      }
      return reply(structuredClone(intent))
    },
  }
}

export async function createLab({ withNestwise = false, env: extra = {} } = {}) {
  const db = new PGlite()
  const stripe = fakeStripe()
  const emails = []
  const pushes = []
  const originalFetch = globalThis.fetch
  const module = await loadWorker()
  module.attach(db)

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url)
    if (url.host === 'api.stripe.com') return stripe.handle(url, init)
    if (url.host === 'api.resend.com') { emails.push(JSON.parse(init.body)); return Response.json({ id: 'email' }) }
    throw Error(`Network is forbidden in this fixture: ${url.host}`)
  }

  const jobsTable = (await read('backend/src/schema.ts')).match(/createJobsTableSql = `([\s\S]*?)`/)[1]
  await db.exec(jobsTable)
  await db.exec(await read('migrations/2026-09-04_add_independent_job_text_fields.sql'))
  await db.exec('alter table jobs add column booking_source text, add column booking_source_detail text')

  const env = {
    DATABASE_URL: 'synthetic-only', APPROVED_EMAILS: 'owner@example.invalid', BOOKING_NOTIFY_EMAIL: 'owner@example.invalid',
    STRIPE_SECRET_KEY: 'sk_test_synthetic', STRIPE_PUBLISHABLE_KEY: 'pk_test_synthetic', STRIPE_TERMINAL_LOCATION_ID: 'tml_synthetic',
    STRIPE_PAYMENT_ATTEMPTS_ENABLED: 'true', STRIPE_WEBHOOK_ENABLED: 'true', STRIPE_WEBHOOK_SECRET: 'synthetic-webhook-secret',
    ONLINE_INVOICE_PAYMENTS_ENABLED: 'true', RESEND_API_KEY: 'synthetic', INVOICE_FROM_EMAIL: 'invoices@example.invalid',
    NESTWISE_ENVIRONMENT: 'staging', NESTWISE_DISPATCH_ENABLED: 'false', ...extra,
  }

  const background = []
  const ctx = { waitUntil: (promise) => background.push(Promise.resolve(promise)) }
  const settle = async () => { while (background.length) await Promise.all(background.splice(0)) }
  const handle = (request) => module.default.fetch(request, env, ctx)
  async function api(method, path, body, token) {
    const response = await handle(new Request(`https://worker.invalid/api/${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), 'CF-Connecting-IP': '203.0.113.7' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }))
    const data = await response.json()
    await settle()
    return { status: response.status, data }
  }

  const registered = await api('POST', 'auth/register', { email: 'owner@example.invalid', name: 'Synthetic Owner', password: 'synthetic-test-password-only' })
  if (registered.status !== 201) throw Error(`Owner was not created: ${JSON.stringify(registered.data)}`)
  const token = registered.data.token

  for (const name of ['2026-09-06_add_offline_payments', '2026-09-07_add_stripe_payment_attempts']) await db.exec(await read(`migrations/${name}.sql`))
  if (withNestwise) {
    for (const name of ['2026-10-07_parts_receipts', '2026-10-07_receipt_discard', '2026-10-11_receipt_restore', ...nestwise]) {
      await db.exec(await read(`migrations/${name}.sql`))
    }
  }
  await db.exec(await read('migrations/2026-12-23_online_invoice_payments.sql'))

  const addJob = async (id, { items = [['Door gasket', 19500], ['Labor', 25000]], ...fields } = {}) => {
    const finance = items.map(([label, cents], index) => ({
      id: `item-${index}`, label, description: '', quantity: 1, unitPriceCents: cents, discountCents: 0, taxable: false, taxRateBps: 0, lineTotalCents: cents, amount: cents / 100,
    }))
    const total = items.reduce((sum, [, cents]) => sum + cents, 0) / 100
    await db.query(
      `insert into jobs (id, customer, phone, email, address, appliance, issue, service_date, service_window, status, invoice, lat, lng, finance_items)
       values ($1, $2, '3175550142', $3, '100 Sample St, Carmel, IN 46032', 'Refrigerator', 'Synthetic', (now() at time zone 'America/Indiana/Indianapolis')::date, '10:00 AM - 12:00 PM', $4, $5, 39.9, -86.1, $6)`,
      [id, fields.customer || 'Jordan Sample', fields.email ?? 'client@example.invalid', fields.status || 'scheduled', total, JSON.stringify(finance)],
    )
  }
  const job = async (id) => (await db.query('select * from jobs where id = $1', [id])).rows[0]
  const attempts = async (id) => (await db.query('select * from stripe_payment_attempts where job_id = $1 order by created_at', [id])).rows

  return {
    db, stripe, emails, pushes, env, token, api, addJob, job, attempts, settle, handle,
    cron: async () => { await module.default.scheduled({}, env, ctx); await settle() },
    webhook: async (type, intentId) => {
      const raw = JSON.stringify({ id: 'evt_synthetic', type, data: { object: stripe.intents.get(intentId) } })
      const time = Math.floor(Date.now() / 1000)
      const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${time}.${raw}`).digest('hex')
      const response = await handle(new Request('https://worker.invalid/api/stripe/webhook', {
        method: 'POST', body: raw, headers: { 'stripe-signature': `t=${time},v1=${signature}` },
      }))
      await settle()
      return response
    },
    close: async () => { await settle(); globalThis.fetch = originalFetch; await db.close() },
  }
}

export const signature = [[[100, 200], [180, 90], [260, 210], [340, 120]], [[400, 160], [560, 150]]]
