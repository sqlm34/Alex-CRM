import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewDatabase } from '../worker/mcp/review'
import { readFileSync } from 'node:fs'
import { mcpRoute } from '../worker/mcp/server'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { Principal } from '../worker/mcp/security'

const env = { DATABASE_URL: 'postgresql://user:password@live.example.test/crm',
  MCP_REVIEW_DATABASE_URL: 'postgresql://user:password@review.example.test/review' }
const reviewer = { id: 'reviewer', phone: '+13175550142', scopes: ['booking:create'], review: true as const }
test('production rejects signed reviewer requests before selecting review storage; staging stays isolated', async () => {
  const production = 'https://alex-crm-api.alexeasyrepair.workers.dev/mcp'
  const staging = 'https://alex-crm-mcp-staging.alexeasyrepair.workers.dev/mcp'
  const issuer = 'https://review-route-test.example/'
  const namespace = 'https://review-route-test.example/identity'
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwk = { ...await exportJWK(publicKey), kid: 'review-route-test', alg: 'RS256', use: 'sig' }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => Response.json({ keys: [jwk] })
  const selected: (Principal | null)[] = []
  const backend = (principal: Principal | null) => {
    selected.push(principal)
    return { limit: async () => true, audit: async () => {},
      execute: async () => ({ source: principal?.review ? 'review' : 'live' }),
      approve: async () => ({}), intent: async () => ({}) }
  }
  const sign = (audience: string, review: boolean) => new SignJWT({ scope: 'booking:create', azp: 'review-client',
    ...(review ? { [`${namespace}/review_account`]: true }
      : { [`${namespace}/phone_number`]: reviewer.phone, [`${namespace}/phone_number_verified`]: true }) })
    .setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).setSubject(review ? 'reviewer' : 'customer')
    .setIssuedAt().setIssuer(issuer).setAudience(audience).setExpirationTime('5m').sign(privateKey)
  const config = (url: string) => ({ MCP_ENABLED: 'true', MCP_RESOURCE_URL: url,
    MCP_OAUTH_ISSUER: issuer, MCP_OAUTH_JWKS_URL: `${issuer}jwks`, MCP_OAUTH_PHONE_CLAIM_NAMESPACE: namespace,
    MCP_REVIEW_SUBJECT: 'reviewer', MCP_REVIEW_CLIENT_IDS: 'review-client' })
  const request = (url: string, token: string, path = '/mcp', body: unknown = {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'getBusinessInfo', arguments: {} },
  }) => new Request(new URL(path, url), { method: 'POST', headers: {
    'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}`,
  }, body: JSON.stringify(body) })
  try {
    const reviewToken = await sign(production, true)
    for (const path of ['/mcp', '/mcp/intent', '/mcp/approval']) {
      selected.length = 0
      const response = await mcpRoute(request(production, reviewToken, path), config(production), backend)
      assert.equal(response.status, 403)
      assert.deepEqual(await response.json(), { error: 'production_account_required' })
      assert.deepEqual(selected, [null], 'Only the live public rate-limit backend may be initialized')
    }
    // Tool discovery cannot expose a usable reviewer session on production either.
    const discovery = await mcpRoute(request(production, reviewToken, '/mcp', {
      jsonrpc: '2.0', id: 2, method: 'tools/list',
    }), config(production), backend)
    assert.equal(discovery.status, 403)
    for (const [url, review] of [[production, false], [staging, true]] as const) {
      selected.length = 0
      const response = await mcpRoute(request(url, await sign(url, review)), config(url), backend)
      assert.equal(response.status, 200)
      const body = await response.json() as { result: { structuredContent: { source: string } } }
      assert.equal(body.result.structuredContent.source, review ? 'review' : 'live')
      assert.equal(selected[1]?.review === true, review)
    }
  } finally { globalThis.fetch = originalFetch }
})
test('directory proof is public exact text, host-pinned and never initializes a database', async () => {
  const config = { MCP_ENABLED: 'true', MCP_RESOURCE_URL: 'https://example.test/mcp', MCP_DIRECTORY_CHALLENGE: 'test-proof-12345678901234567890' }
  const backend = () => { throw Error('Must not touch storage') }
  const url = 'https://example.test/.well-known/openai-apps-challenge'
  const result = await mcpRoute(new Request(url), config, backend)
  assert.equal(result.status, 200)
  assert.equal(await result.text(), config.MCP_DIRECTORY_CHALLENGE)
  assert.equal((await mcpRoute(new Request(url), { ...config, MCP_DIRECTORY_CHALLENGE: '' }, backend)).status, 404)
  assert.equal((await mcpRoute(new Request(url, { method: 'POST' }), config, backend)).status, 404)
  assert.equal((await mcpRoute(new Request(url.replace('example.test', 'other.test')), config, backend)).status, 403)
})
test('ordinary clients and anonymous requests retain the exact live environment', () => {
  assert.equal(reviewDatabase(env, null), env)
  assert.equal(reviewDatabase(env, { ...reviewer, review: undefined }), env)
})
test('review account selects a different host without modifying the shared environment', () => {
  const selected = reviewDatabase(env, reviewer)
  assert.equal(selected.DATABASE_URL, env.MCP_REVIEW_DATABASE_URL)
  assert.notEqual(selected, env)
  assert.equal(new URL(env.DATABASE_URL).hostname, 'live.example.test')
})
test('review database missing, malformed or sharing live host fails closed', () => {
  for (const url of ['', 'invalid', 'https://review.example.test/db', env.DATABASE_URL,
    'postgresql://different:password@live.example.test/other']) {
    assert.throws(() => reviewDatabase({ ...env, MCP_REVIEW_DATABASE_URL: url }, reviewer), /review_environment_unavailable/)
  }
})
test('review notifications are disabled and both query paths use the isolated database', () => {
  const source = readFileSync(new URL('../worker/index.ts', import.meta.url), 'utf8')
  const block = source.slice(source.indexOf('return mcpRoute('), source.indexOf("if (request.method === 'OPTIONS')"))
  assert.match(block, /getSql\(isolatedEnv\)/)
  assert.match(block, /connectionString: isolatedEnv\.DATABASE_URL/)
  assert.match(block, /notificationEnv: principal\?\.review \? \{\} : env/)
  assert.match(block, /notify: \(value, event\) => \{\s*if \(principal\?\.review\) return/)
})

test('pooler aliases cannot bypass review database separation', () => {
  for (const host of ['ep-live.example.test', 'ep-live-pooler.example.test', 'ep-live.example.test.']) {
    assert.throws(() => reviewDatabase({ DATABASE_URL: 'postgresql://u:p@ep-live-pooler.example.test/crm',
      MCP_REVIEW_DATABASE_URL: `postgresql://u:p@${host}/review` }, reviewer), /review_environment_unavailable/)
  }
})
