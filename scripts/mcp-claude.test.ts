import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { mcpRoute } from '../worker/mcp/server'
import { selfCheckMcp, watchMcp } from '../worker/mcp/health'
import { jobPushPresentation } from '../shared/push-presentation'
import { jobSourceLabel } from '../src/bookingSource'
import { workizTrigger } from '../worker/workizSync'
import { fixture } from './mcp-fixture'

const origin = 'https://example.com', phone = '+13175550142'
const env = { MCP_ENABLED: 'true', MCP_WRITES_ENABLED: 'true', MCP_GUEST_BOOKING_ENABLED: 'true', MCP_RESOURCE_URL: `${origin}/mcp`, TURNSTILE_SITE_KEY: 'test', MCP_OAUTH_ISSUER: 'https://guest-test.example/' }
type Fixture = Awaited<ReturnType<typeof fixture>>
const visit = () => ({ zip: '46032', address: '1 Civic Square, Carmel, IN', date: '2027-01-12', service: { appliance: 'stove', issue: 'Does not heat' } })
const booking = () => ({ ...visit(), customer: 'TEST Customer', phone, window: '9:00 AM - 11:00 AM', confirmed: true, idempotencyKey: crypto.randomUUID() })
const send = (f: Fixture, path: string, body: unknown, headers: Record<string, string> = {}, settings: Record<string, string> = env) => mcpRoute(new Request(origin + path, { method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) }), settings, f.backend)
async function connect(f: Fixture) {
  const client = new Client({ name: 'Anthropic', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp/claude`), { fetch: async (input: any, init: any) => mcpRoute(new Request(input, init), env, f.backend) }))
  return { client, tool: async (name: string, args = {}) => (await client.callTool({ name, arguments: args })) as any }
}
async function finish(f: Fixture, confirmationUrl: string) {
  const intent = new URLSearchParams(new URL(confirmationUrl).hash.slice(1)).get('intent')
  const response = await send(f, '/mcp/confirm/guest/finish', { intent, device_id: 'test-device-123', started_at: Date.now() - 20000, turnstile_token: 'synthetic', website: '' }, { Origin: origin })
  return { status: response.status, body: await response.json() as any }
}

test('every tool has what the Claude directory checks, and none is a dead end', async () => {
  const f = await fixture()
  try {
    const { client, tool } = await connect(f)
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map(item => item.name), ['getBusinessInfo', 'getServices', 'getBusinessPolicies', 'checkServiceArea', 'getAvailableSlots', 'createBooking'])
    for (const item of tools) {
      assert.ok(item.title && item.annotations?.title === item.title, item.name)
      assert.equal(item.annotations?.readOnlyHint, item.name !== 'createBooking')
      assert.equal(item.annotations?.destructiveHint, false)
      assert.ok(item.name.length <= 64)
      assert.equal(item._meta, undefined)
      // The directory refuses descriptions that tell Claude how to behave.
      assert.doesNotMatch(`${item.description} ${JSON.stringify(item.inputSchema)}`, /\b(never|must|always|do not|don't|ask the customer|read back)\b/i, item.name)
      for (const [key, value] of Object.entries((item.inputSchema as any).properties || {})) if (key !== 'service') assert.ok((value as any).description, `${item.name}.${key}`)
    }
    for (const [name, args] of [['getBusinessInfo', {}], ['getServices', {}], ['getBusinessPolicies', {}], ['checkServiceArea', { zip: '46032' }], ['getAvailableSlots', visit()], ['createBooking', booking()]] as const) {
      const answer = await tool(name, args)
      assert.ok(!answer.isError, name)
      assert.ok(Object.keys(answer.structuredContent).length)
    }
    const info = (await tool('getBusinessInfo')).structuredContent
    assert.match(info.changesAndCancellations, /\(463\) 248-8429/)
    assert.equal((await tool('checkServiceArea', { zip: '90210' })).structuredContent.covered, false)
    // No answer names a step that this list doesn't have.
    for (const zip of ['46032', '90210', '46240']) {
      const area = (await tool('checkServiceArea', { zip })).structuredContent
      assert.deepEqual(Object.keys(area), ['covered', 'reason', 'message'], zip)
      assert.match(area.message, zip === '46032' ? /^In the service area/ : zip === '90210' ? /does not serve this ZIP code.*\(463\) 248-8429/ : /street address|service area/)
    }
    assert.deepEqual((await tool('getAvailableSlots', visit())).structuredContent.windows, ['9:00 AM - 11:00 AM'])
    await client.close()
  } finally { await f.db.close() }
})
test('a customer books from Claude: saved after the button, once, and marked Claude', async () => {
  const f = await fixture()
  try {
    await watchMcp({ query: f.deps.query, alert: async () => {}, selfCheck: async () => '' }) // the five-minute schedule allows the new source
    const { client, tool } = await connect(f), details = booking()
    const pending = (await tool('createBooking', details)).structuredContent
    assert.equal(pending.confirmed, false)
    assert.match(pending.instruction, /^Not booked yet/)
    assert.equal((await f.deps.query('select * from jobs')).length, 0)
    const saved = await finish(f, pending.confirmationUrl)
    assert.equal(saved.body.confirmed, true)
    const again = (await tool('createBooking', details)).structuredContent
    assert.deepEqual([again.confirmed, again.bookingId], [true, saved.body.bookingId])
    const jobs = await f.deps.query('select * from jobs')
    assert.equal(jobs.length, 1)
    assert.equal(jobs[0].booking_source_detail, 'claude_assistant')
    assert.equal(jobs[0].appliance, 'Oven repair')
    assert.match(jobs[0].job_text, /^Booked in Claude\. The phone number is not verified/)
    assert.equal((f.notifications[0] as any).booking_source_detail, 'claude_assistant')
    assert.equal((await finish(f, (await tool('createBooking', booking())).structuredContent.confirmationUrl)).body.error, 'slot_unavailable')
    // The owner's block list and the risk check stand in the way here as well.
    f.deps.checkRisk = async () => { const { McpError } = await import('../worker/mcp/security'); throw new McpError('manual_review_required', 409) }
    assert.equal((await finish(f, (await tool('createBooking', { ...booking(), date: '2027-01-13' })).structuredContent.confirmationUrl)).body.error, 'manual_review_required')
    await client.close()
  } finally { await f.db.close() }
})
test('before the column is widened an order from Claude is still saved', async () => {
  const f = await fixture()
  try {
    const { tool } = await connect(f)
    assert.equal((await finish(f, (await tool('createBooking', booking())).structuredContent.confirmationUrl)).body.confirmed, true)
    assert.equal((await f.deps.query('select booking_source_detail from jobs'))[0].booking_source_detail, 'mcp_assistant')
    const { allowClaudeSource } = await import('../worker/mcp/health')
    await allowClaudeSource(f.deps.query); await allowClaudeSource(f.deps.query)
    await f.deps.query("update jobs set booking_source_detail='claude_assistant'")
    await assert.rejects(f.deps.query("update jobs set booking_source_detail='other'"))
  } finally { await f.db.close() }
})
test('no sign-in is ever asked for, refusals explain themselves, and ChatGPT keeps its own list', async () => {
  const f = await fixture()
  try {
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
    for (const headers of [{}, { Authorization: 'Bearer something' }, { Origin: 'https://claude.ai' }] as Record<string, string>[]) {
      const response = await send(f, '/mcp/claude', list, headers)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('WWW-Authenticate'), null)
    }
    const stranger = await send(f, '/mcp/claude', list, { Origin: 'https://evil.example' })
    assert.deepEqual([stranger.status, stranger.headers.get('WWW-Authenticate')], [403, null])
    assert.equal((await send(f, '/mcp/claude', list, {}, { ...env, MCP_GUEST_BOOKING_ENABLED: 'false' })).status, 404)
    const { tool } = await connect(f)
    const outside = await tool('getAvailableSlots', { ...visit(), zip: '90210' })
    assert.equal(outside.isError, true)
    assert.equal(outside.structuredContent.error, 'outside_service_area')
    assert.match(outside.structuredContent.message, /does not serve this ZIP code.*\(463\) 248-8429/)
    const chatgptOutside = (await (await send(f, '/mcp', { ...list, method: 'tools/call', params: { name: 'getAvailableSlots', arguments: { ...visit(), zip: '90210', service: { ...visit().service, diagnosis: 'unknown', requestedService: 'repair' } } } })).json() as any).result.structuredContent
    assert.equal(chatgptOutside.error, 'address_requires_manual_review')
    assert.equal((await tool('getAvailableSlots', { ...visit(), date: '2027-02-30' })).structuredContent.error, 'invalid_date')
    const chatgpt = (await (await send(f, '/mcp', list)).json() as any).result.tools
    assert.equal(chatgpt.length, 8)
    assert.ok(chatgpt.every((item: any) => item._meta.securitySchemes))
    const old = (await (await send(f, '/mcp', { ...list, method: 'tools/call', params: { name: 'createBooking', arguments: { ...booking(), service: { ...visit().service, diagnosis: 'unknown', requestedService: 'repair' } } } })).json() as any).result.structuredContent
    const saved = await finish(f, old.confirmationUrl)
    const [job] = await f.deps.query('select booking_source_detail,job_text from jobs where id=$1', [saved.body.bookingId])
    assert.equal(job.booking_source_detail, 'mcp_assistant')
    assert.match(job.job_text, /^Booked in ChatGPT/)
    assert.equal(await selfCheckMcp(env, request => mcpRoute(request, env, f.backend), ['46032']), '')
  } finally { await f.db.close() }
})
test('the CRM shows where the order came from', () => {
  assert.equal(jobSourceLabel({ bookingSource: 'website', bookingSourceDetail: 'claude_assistant' }), 'Claude')
  assert.equal(jobSourceLabel({ bookingSource: 'website', bookingSourceDetail: 'mcp_assistant' }), 'ChatGPT')
  assert.match(jobPushPresentation('created', 'website', 'claude_assistant', 'x').title, /^Claude/)
  assert.equal(workizTrigger('POST', '/mcp/claude'), 'refresh')
})
