import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBackend, canonicalAppliance } from '../worker/mcp/backend'
import { mcpRoute } from '../worker/mcp/server'
import { selfCheckMcp, watchMcp } from '../worker/mcp/health'
import { guestConfirmationPage } from '../worker/mcp/guestConfirmation'
import { defaultReceptionistSettings } from '../shared/receptionist'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { fixture } from './mcp-fixture'

const phone = '+13175550142', origin = 'https://example.com'
const env = { MCP_ENABLED: 'true', MCP_WRITES_ENABLED: 'true', MCP_GUEST_BOOKING_ENABLED: 'true', MCP_RESOURCE_URL: `${origin}/mcp`, TURNSTILE_SITE_KEY: 'test',
  MCP_OAUTH_ISSUER: 'https://guest-test.example/', MCP_OAUTH_JWKS_URL: 'https://guest-test.example/jwks', MCP_CONFIRM_CLIENT_ID: 'c',
  MCP_CONFIRM_AUTH_URL: 'https://guest-test.example/authorize', MCP_CONFIRM_TOKEN_URL: 'https://guest-test.example/token' }
const details = () => ({ customer: 'TEST Customer', phone, address: '1 Civic Square, Carmel, IN', zip: '46032', date: '2027-01-12', window: '9:00 AM - 11:00 AM',
  service: { appliance: 'stove', issue: 'Does not heat', diagnosis: 'unknown', requestedService: 'repair' }, confirmed: true, idempotencyKey: crypto.randomUUID() })
const post = (path: string, body: unknown, headers = {}) => new Request(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) })
type Fixture = Awaited<ReturnType<typeof fixture>>
const rpc = async (f: Fixture, method: string, params = {}, headers = {}) => (await mcpRoute(post('/mcp', { jsonrpc: '2.0', id: 1, method, params }, headers), env, f.backend)).json() as any
const tool = async (f: Fixture, name: string, args: unknown, headers = {}) => (await rpc(f, 'tools/call', { name, arguments: args }, headers)).result.structuredContent
const page = async (f: Fixture, step: string, body: unknown, headers: Record<string, string> = { Origin: origin }) => {
  const response = await mcpRoute(post(`/mcp/confirm/guest/${step}`, body, headers), env, f.backend)
  return { status: response.status, body: await response.json() as any }
}
const finish = (intent: string) => ({ intent, device_id: 'test-device-123', started_at: Date.now() - 20000, turnstile_token: 'synthetic', website: '' })
const intentOf = (value: any) => new URLSearchParams(new URL(value.confirmationUrl).hash.slice(1)).get('intent')!
const keyPair = generateKeyPair('RS256') // one pair for the file: the server keeps the issuer's keys between requests
async function signedIn() {
  const { privateKey, publicKey } = await keyPair
  const jwk = { ...await exportJWK(publicKey), kid: 'guest', alg: 'RS256', use: 'sig' }
  const original = globalThis.fetch
  globalThis.fetch = async () => Response.json({ keys: [jwk] })
  const header = async (number: string) => ({ Authorization: `Bearer ${await new SignJWT({ scope: 'booking:create booking:read booking:cancel', phone_number: number, phone_number_verified: true })
    .setProtectedHeader({ alg: 'RS256', kid: 'guest' }).setSubject(number).setIssuedAt().setIssuer(env.MCP_OAUTH_ISSUER).setAudience(env.MCP_RESOURCE_URL).setExpirationTime('5m').sign(privateKey)}` })
  return { header, restore: () => { globalThis.fetch = original } }
}

test('a guest books from the chat to the CRM without an account, once', async () => {
  const f = await fixture()
  try {
    const booking = details()
    const pending = await tool(f, 'createBooking', booking)
    assert.equal(pending.confirmed, false)
    assert.match(pending.confirmationUrl, /\/mcp\/confirm\/guest#intent=/)
    assert.equal((await f.deps.query('select * from jobs')).length, 0)
    const intent = intentOf(pending)
    const shown = await page(f, 'details', { intent })
    assert.equal(shown.body.customer, booking.customer)
    assert.equal(shown.body.diagnosticFee, '$89')
    assert.equal(shown.body.contactPhone, '(463) 248-8429')
    assert.ok(!('idempotencyKey' in shown.body))
    const saved = await page(f, 'finish', finish(intent))
    assert.equal(saved.body.confirmed, true)
    assert.deepEqual((await page(f, 'finish', finish(intent))).body, saved.body) // the button pressed twice
    assert.equal((await tool(f, 'createBooking', booking)).bookingId, saved.body.bookingId) // the assistant asks again
    const jobs = await f.deps.query('select * from jobs')
    assert.equal(jobs.length, 1)
    assert.equal(jobs[0].booking_source_detail, 'mcp_assistant')
    assert.equal(jobs[0].appliance, 'Oven repair')
    assert.match(jobs[0].job_text, /not verified/)
    assert.equal(jobs[0].address, '1 Civic Square, Carmel, IN, 46032')
    assert.equal(f.notifications.length, 1)
    const taken = await tool(f, 'createBooking', { ...details(), customer: 'Second Customer' })
    const refused = await page(f, 'finish', finish(intentOf(taken)))
    assert.deepEqual([refused.status, refused.body.error], [409, 'slot_unavailable'])
  } finally { await f.db.close() }
})
test('the form ChatGPT learned before guest booking still works', async () => {
  const f = await fixture()
  try {
    const old = await tool(f, 'createBooking', { ...details(), address: '1 Civic Square, Carmel, IN 46032', email: 'test@example.com', confirmationToken: crypto.randomUUID() })
    const saved = await page(f, 'finish', finish(intentOf(old)))
    const [job] = await f.deps.query('select * from jobs where id=$1', [saved.body.bookingId])
    assert.equal(job.email, 'test@example.com')
    assert.equal(job.address, '1 Civic Square, Carmel, IN 46032')
    assert.equal((await tool(f, 'createBooking', { ...details(), date: '2027-01-13', email: 'not an email' })).confirmationRequired, true)
    // An intent saved by the previous version, just before the update.
    const { digest, guestPrincipal } = await import('../worker/mcp/security')
    const before = { ...details(), date: '2027-01-14', service: { ...details().service, appliance: 'Oven repair' }, email: '' }, token = crypto.randomUUID()
    await f.deps.query("insert into mcp_intents values($1,$2,'createBooking',$3::jsonb,now()+interval '10 minutes')", [await digest(token), (await guestPrincipal(before.idempotencyKey, phone)).id, JSON.stringify(before)])
    assert.equal((await page(f, 'finish', finish(token))).body.confirmed, true)
  } finally { await f.db.close() }
})
test('with and without a sign-in the list of tools is the same; a guest is told to call about an existing booking', async () => {
  const f = await fixture(), user = await signedIn()
  try {
    const guest = (await rpc(f, 'tools/list')).result.tools, signed = (await rpc(f, 'tools/list', {}, await user.header(phone))).result.tools
    assert.equal(guest.length, 8)
    assert.deepEqual(guest, signed)
    const create = guest.find((item: any) => item.name === 'createBooking')
    assert.ok(!create.inputSchema.required.includes('email'))
    assert.deepEqual(create._meta.securitySchemes[0], { type: 'noauth' })
    for (const name of ['getBookingStatus', 'cancelBooking']) {
      const answer = await tool(f, name, { bookingId: 'J-1', ...(name === 'cancelBooking' ? { confirmed: true, idempotencyKey: crypto.randomUUID() } : {}) })
      assert.equal(answer.available, false)
      assert.match(answer.message, /\(463\) 248-8429/)
    }
  } finally { user.restore(); await f.db.close() }
})
test('a customer who signed in books on the same page; only a verified phone opens the booking', async () => {
  const f = await fixture(), user = await signedIn()
  try {
    const mine = await user.header(phone), stranger = await user.header('+13175550199')
    const booking = details()
    const saved = await page(f, 'finish', finish(intentOf(await tool(f, 'createBooking', booking, mine))))
    assert.equal(saved.body.confirmed, true)
    const [job] = await f.deps.query('select job_text from jobs where id=$1', [saved.body.bookingId])
    assert.equal(job.job_text, '')
    assert.equal((await tool(f, 'createBooking', booking, mine)).confirmed, true)
    assert.equal((await tool(f, 'getBookingStatus', { bookingId: saved.body.bookingId }, mine)).status, 'scheduled')
    assert.equal((await tool(f, 'getBookingStatus', { bookingId: saved.body.bookingId }, stranger)).error, 'booking_not_found')
    assert.equal((await tool(f, 'getBookingStatus', { bookingId: saved.body.bookingId })).available, false)
  } finally { user.restore(); await f.db.close() }
})
test('the confirmation page answers only itself', async () => {
  const f = await fixture()
  try {
    const intent = intentOf(await tool(f, 'createBooking', details()))
    assert.equal((await page(f, 'details', { intent }, {})).status, 403)
    assert.equal((await page(f, 'details', { intent }, { Origin: 'https://evil.example' })).status, 403)
    assert.equal((await page(f, 'details', { intent: crypto.randomUUID() })).status, 404)
    assert.equal((await mcpRoute(post('/mcp/confirm/guest/problem', { intent }, { Origin: origin }), env, f.backend)).status, 204)
    assert.equal((await page(f, 'problem', { intent: crypto.randomUUID() })).status, 404)
    assert.equal((await f.deps.query("select * from mcp_audit where outcome='failed:human_check'")).length, 1)
    const html = await guestConfirmationPage(env).text()
    assert.ok(!html.includes('turnstile.ready('))
    assert.match(html, /booking-terms\.html/)
    new Function(html.match(/<script nonce[^>]*>([\s\S]*)<\/script>/)![1])
  } finally { await f.db.close() }
})
test('everyday words, wrong dates and refusals get a clear answer', async () => {
  const offered = defaultReceptionistSettings.appliances
  for (const [word, label] of [['Oven', 'Oven repair'], ['gas range', 'Oven repair'], ['Stove repair', 'Oven repair'], ['cooktop', 'Oven repair'], ['ice maker', 'Refrigerator repair'],
    ['Ice-maker', 'Refrigerator repair'], ['freezer', 'Refrigerator repair'], ['washer repair', 'Washer repair'], ['microwave', 'microwave'], ['range hood', 'range hood'], ['garbage disposal', 'garbage disposal']])
    assert.equal(canonicalAppliance(word, offered), label)
  assert.equal(canonicalAppliance('oven', ['Washer repair']), 'oven')
  const f = await fixture()
  try {
    const { customer: _c, phone: _p, window: _w, idempotencyKey: _i, confirmed: _k, ...slots } = details()
    assert.equal((await tool(f, 'getAvailableSlots', { ...slots, date: '2027-02-30' })).error, 'invalid_date')
    const refused = await tool(f, 'getAvailableSlots', { ...slots, zip: '90210' })
    assert.match(refused.message, /\(463\) 248-8429/)
    assert.equal((await f.deps.query("select * from mcp_audit where outcome like 'failed:%'")).length, 0) // a refusal is not an outage
  } finally { await f.db.close() }
})
test('the owner gets one email when booking breaks, and none while it works', async () => {
  const f = await fixture()
  const mails: string[] = []
  const check = () => selfCheckMcp(env, request => mcpRoute(request, env, f.backend), ['46032'])
  const watch = (selfCheck = check) => watchMcp({ query: f.deps.query, alert: async (_subject, text) => { mails.push(text) }, selfCheck })
  try {
    assert.equal(await watch(), 'ok')
    assert.equal(await watch(async () => { throw Error('once a day only') }), 'ok')
    const availability = f.deps.availability
    f.deps.availability = async () => { throw Error('secret-database-text') }
    assert.match(await check(), /free times/)
    assert.equal(await watch(), 'told')
    assert.equal(await watch(), 'already told')
    assert.equal(mails.length, 1)
    assert.ok(!mails[0].includes('secret'))
    f.deps.availability = availability
    assert.equal(await check(), '')
    assert.equal((await f.deps.query('select * from jobs')).length, 0)
  } finally { await f.db.close() }
})
void createBackend
