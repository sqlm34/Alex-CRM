// The real Worker with an in-memory PostgreSQL. No network, no credentials; every person, phone and price is invented.
// APPROVAL_WORKER=<file> runs the same checks on a ready Worker bundle, for example the live one after approval-live-patch.mjs.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { generateKeyPairSync } from 'node:crypto'
import { build } from 'esbuild'
import { PGlite } from '@electric-sql/pglite'

const root = new URL('../../', import.meta.url)
const shim = `
  export class Pool { constructor() { throw Error('Pool is not used here') } }
  export const neon = () => globalThis.approvalLabSql`
async function loadWorker() {
  const ready = process.env.APPROVAL_WORKER
  const { outputFiles } = await build({
    ...(ready ? { stdin: { contents: readFileSync(ready, 'utf8').replace('return cs(env.DATABASE_URL);', 'return globalThis.approvalLabSql;'), resolveDir: fileURLToPath(root), loader: 'js' } }
      : { stdin: { contents: "export {default} from './worker/index.ts'", resolveDir: fileURLToPath(root), loader: 'ts' } }),
    bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'error', external: ['cloudflare:*'],
    plugins: [{ name: 'own-database', setup(b) {
      b.onResolve({ filter: /^@neondatabase\/serverless$/ }, () => ({ path: 'database', namespace: 'lab' }))
      b.onLoad({ filter: /.*/, namespace: 'lab' }, () => ({ contents: shim, loader: 'js' }))
    } }],
  })
  const folder = mkdtempSync(join(tmpdir(), 'approval-lab-'))
  try {
    writeFileSync(join(folder, 'worker.mjs'), outputFiles[0].text)
    return (await import(pathToFileURL(join(folder, 'worker.mjs')).href)).default
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

export async function createLab(settings = {}) {
  const db = new PGlite(), pushes = [], blocked = []
  const bind = args => args?.map(value => value === undefined ? null : value)
  globalThis.approvalLabSql = {
    query: async (text, args) => (await db.query(text, bind(args))).rows,
    transaction: async list => { const out = []; for (const step of typeof list === 'function' ? list(globalThis.approvalLabSql) : list) out.push(await step); return out },
  }
  const worker = await loadWorker(), realFetch = globalThis.fetch
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url)
    if (url.host === 'oauth2.googleapis.com') return Response.json({ access_token: 'invented' })
    if (url.host === 'fcm.googleapis.com') { pushes.push(JSON.parse(init.body).message); return Response.json({}) }
    blocked.push(url.host)
    throw Error(`No network in this lab: ${url.host}`)
  }
  await db.exec(readFileSync(new URL('backend/src/schema.ts', root), 'utf8').match(/createJobsTableSql = `([\s\S]*?)`/)[1])
  await db.exec(readFileSync(new URL('migrations/2026-09-04_add_independent_job_text_fields.sql', root), 'utf8'))
  await db.exec('alter table jobs add column if not exists booking_source text, add column if not exists booking_source_detail text')
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
  const env = { DATABASE_URL: 'postgres://lab', APPROVED_EMAILS: 'owner@example.invalid', FIREBASE_PROJECT_ID: 'lab', FIREBASE_CLIENT_EMAIL: 'lab@example.invalid', FIREBASE_PRIVATE_KEY: privateKey, ...settings }
  const background = []
  const ctx = { waitUntil: promise => background.push(Promise.resolve(promise)) }
  const handle = request => worker.fetch(request, env, ctx)
  const settle = async () => { while (background.length) await Promise.all(background.splice(0)) }
  async function api(method, path, body, token) {
    const response = await handle(new Request(`https://worker.invalid/api/${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', 'User-Agent': 'Lab phone', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }))
    const data = await response.json()
    await settle()
    return { status: response.status, data }
  }
  const registered = await api('POST', 'auth/register', { email: 'owner@example.invalid', name: 'Lab Owner', password: 'invented-password-only' })
  if (registered.status !== 201) throw Error(`no owner: ${JSON.stringify(registered.data)}`)
  const token = registered.data.token
  // Payments as the CRM saves them, for the browser walk.
  for (const name of ['2026-09-05_add_price_book_items', '2026-09-06_add_offline_payments', '2026-09-07_add_stripe_payment_attempts']) await db.exec(readFileSync(new URL(`migrations/${name}.sql`, root), 'utf8'))
  await db.exec('alter table offline_payments add column if not exists void_disposition text')
  const item = ([label, cents, quantity = 1], index) => ({ id: `item-${index}`, label, description: 'inside note', quantity, unitPriceCents: cents, discountCents: 0, taxable: false, taxRateBps: 0, lineTotalCents: cents * quantity, amount: cents * quantity / 100 })
  const price = async (id, lines) => {
    const items = lines.map(item)
    await db.query('update jobs set finance_items = $2, invoice = $3 where id = $1', [id, JSON.stringify(items), items.reduce((sum, row) => sum + row.lineTotalCents, 0) / 100])
  }
  const pay = async (id, ...cents) => { await db.query('update jobs set payments = $2 where id = $1', [id, JSON.stringify(cents.map((amount, index) => ({ id: `payment-${index}`, amountCents: amount, amount: amount / 100, method: 'zelle', paidAt: '2026-12-30T15:00:00.000Z' })))]) }
  const addJob = async (id, lines = [['Drain pump', 16500], ['Labor', 17500]], fields = {}) => {
    await db.query(
      `insert into jobs (id, customer, phone, email, address, appliance, issue, service_date, service_window, status, invoice, lat, lng, finance_items)
       values ($1, $2, '(317) 555-0142', 'client@example.invalid', '100 Sample St, Carmel, IN 46032', 'Washer repair', 'Will not drain', (now() at time zone 'America/Indiana/Indianapolis')::date, '10:00 AM - 12:00 PM', $3, 0, 39.9, -86.1, '[]')`,
      [id, fields.customer || 'Nora Whitfield', fields.status || 'in_progress'])
    await price(id, lines)
  }
  const cron = async () => { await worker.scheduled({}, env, ctx); await settle() }
  return { db, api, cron, token, addJob, price, pay, pushes, blocked, handle, settle, close: async () => { await settle(); globalThis.fetch = realFetch; await db.close() } }
}
export const signature = [[[100, 200], [180, 90], [260, 210], [340, 120]], [[400, 160], [560, 150]]]
