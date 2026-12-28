// Patches a small stand-in that copies the names and lines of the live Worker bundle, then runs the patched result.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { after, test } from 'node:test'

const live = `function json(params) {
  throw Error("wrong json helper");
}
function inventoryRoute(request) {
    const url2 = new URL(request.url);
  return url2;
}
async function processBookingNotifications(env) {
}
function nestwiseEnvironment(env) {
  return env;
}
async function requireAuth(request, sql) {
  return { role: request.headers.get("x-role") };
}
function requireOwner(user) {
  if (user.role !== "owner") throw Object.assign(Error("Forbidden"), { status: 403 });
}
function getSql(env) {
  return env.sql;
}
function json2(body2, request, env, status = 200) {
  return new Response(JSON.stringify(body2), { status });
}
var index_default = {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(processBookingNotifications(env).catch(() => console.error("Booking notification processing failed")));
  },
  async fetch(request, env, ctx) {
    env = nestwiseEnvironment(env);
    const mcpPath = new URL(request.url).pathname;
    if (mcpPath === "/mcp") return new Response("mcp");
    const url2 = new URL(request.url);
    try {
      if (url2.pathname === "/api/health" && request.method === "GET") {
        return json2({ ok: true, service: "alex-crm-worker" }, request, env);
      }
      if (url2.pathname.startsWith("/api/nestwise/")) {
        return json2({ nestwise: true }, request, env);
      }
      return json2({ error: "Not found" }, request, env, 404);
    } catch (error) {
      return json2({ error: error.message }, request, env, error.status || 500);
    }
  }
};
export {
  index_default as default
};
`
const folder = mkdtempSync(join(tmpdir(), 'workiz-patch-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const patch = (text, name) => {
  const [before, result] = [join(folder, `${name}-before.js`), join(folder, `${name}.mjs`)]
  writeFileSync(before, text)
  execFileSync(process.execPath, ['scripts/workiz-sync-live-patch.mjs', before, result], { stdio: 'pipe' })
  return result
}

test('the patched bundle answers as before, and the link is owner-only and does nothing without a key', async () => {
  const file = patch(live, 'good')
  assert.ok(readFileSync(file, 'utf8').includes('function json(params) {'))
  const worker = (await import(pathToFileURL(file))).default
  const queries = [], waits = [], ctx = { waitUntil: promise => waits.push(promise) }
  const env = { sql: { async query(text) { queries.push(text); throw Object.assign(Error('no table'), { code: '42P01' }) } } }
  const call = async (path, method = 'GET', role = 'owner', body) => {
    const response = await worker.fetch(new Request(`https://crm.test${path}`,
      { method, headers: { 'x-role': role }, body: body && JSON.stringify(body) }), env, ctx)
    return [response.status, await response.text()]
  }
  assert.deepEqual(await call('/api/health'), [200, '{"ok":true,"service":"alex-crm-worker"}'])
  assert.deepEqual(await call('/api/nestwise/x'), [200, '{"nestwise":true}'])
  assert.deepEqual(await call('/api/jobs', 'POST'), [404, '{"error":"Not found"}'])
  assert.deepEqual(await call('/mcp', 'POST'), [200, 'mcp'])
  await worker.scheduled({}, env, ctx)
  await Promise.all(waits)
  assert.equal(queries.length, 0)
  assert.deepEqual(await call('/api/workiz-sync', 'GET', 'technician'), [403, '{"error":"Forbidden"}'])
  assert.deepEqual(await call('/api/workiz-sync'), [200, '{"keySet":false,"mode":"off","summary":null,"waiting":[]}'])
  assert.deepEqual(await call('/api/workiz-sync', 'POST', 'owner', { mode: 'observe' }), [409, '{"error":"WORKIZ_API_KEY is not set"}'])
  assert.equal((await call('/api/workiz-sync', 'POST', 'owner', { mode: 'on' }))[0], 400)
})

test('the patch stops when a live name, helper or anchor is not what it expects', () => {
  const stops = (text, reason) => assert.throws(() => patch(text, 'bad'), error => reason.test(String(error.stderr)))
  stops(live.replaceAll('json2', 'json3'), /helper missing, renamed or not unique/)
  stops(live.replaceAll('url2', 'url'), /anchor not unique/)
  stops(live.replace('return new Response("mcp");\n    const url2 =', 'return new Response("mcp");\n    const url3 ='), /request address renamed/)
  stops(live.replace('function json2(body2, request, env, status = 200) {', 'function json2(params) {'), /helper missing, renamed or not unique/)
  stops(live.replace('if (url2.pathname.startsWith("/api/nestwise/")) {', 'if (url2.pathname.startsWith("/api/other/")) {'), /anchor not unique/)
})

test('a bundle that already has the link gets the new link in place of the old one, and nothing else changes', () => {
  const once = readFileSync(patch(live, 'once'), 'utf8')
  const older = once.replace('Refrigerator repair', 'Older text')
  assert.notEqual(older, once)
  assert.equal(readFileSync(patch(older, 'twice'), 'utf8'), once)
  const stops = (text, reason) => assert.throws(() => patch(text, 'bad'), error => reason.test(String(error.stderr)))
  stops(once.replace('requireOwner(user);\n        if (request.method', 'if (request.method'), /changed by hand/)
  stops(`${once}\nvar more = 1;\n`, /not where it is expected/)
})
