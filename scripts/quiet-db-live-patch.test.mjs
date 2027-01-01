// The patch on a small stand-in with the names and lines of the live Worker bundle, and the patched result running.
import assert from 'node:assert/strict'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { applyPatch } from './quiet-db-live-patch.mjs'

const live = `var __name = (target, value) => target;
function nestwiseEnvironment(env) { return env; }
function getSql(env) { env.opened++; return { query: async () => [] }; }
var calendarConnected = /* @__PURE__ */ __name((env) => Boolean(env.BOOKING), "calendarConnected");
var index_default = {
  async scheduled(_event, env, ctx) {
    env = nestwiseEnvironment(env);
    ctx.waitUntil(getSql(env).query("work"));
  },
  async fetch(request, env, ctx) {
    env = nestwiseEnvironment(env);
    WorkizSync20261227.queueWorkizSync(request, env, ctx, () => getSql(env));
    return new Response("as before");
  }
};
export {
  index_default as default
};

// CRM <-> Workiz link (branch feat/workiz-sync). Inert without WORKIZ_API_KEY and an owner-chosen mode.
var WorkizSync20261227 = (() => {
function workizApi(key, fetcher) { return { call: async () => ({ data: [], hasMore: false }) }; }
function queueWorkizSync() {}
return { workizApi, queueWorkizSync };
})();
`
test('the patched bundle notes changes, sleeps when it may and answers as before', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'quiet-patch-')), 'worker.mjs')
  writeFileSync(file, applyPatch(live))
  const worker = (await import(pathToFileURL(file))).default, notes = new Map(), waits = []
  const ctx = { waitUntil: promise => waits.push(promise) }, settle = async () => { while (waits.length) await Promise.all(waits.splice(0)) }
  const env = { opened: 0, ATTACHMENTS_BUCKET: { get: async key => notes.has(key) ? { text: async () => notes.get(key) } : null, put: async (key, value) => { notes.set(key, value) } } }
  const tick = async () => { env.opened = 0; await worker.scheduled({}, env, ctx); await settle(); return env.opened }
  assert.ok(await tick() > 0)
  assert.equal(await tick(), 0)
  assert.equal(await (await worker.fetch(new Request('https://crm.test/api/jobs', { method: 'POST' }), env, ctx)).text(), 'as before')
  await settle()
  assert.ok(await tick() > 0)
})
test('the patch stops when the live code is not what it expects', () => {
  for (const [from, to] of [['async scheduled(_event', 'async scheduled(event'], ['queueWorkizSync(request', 'queueWorkizSync(req'], ['calendarConnected = ', 'calendarReady = '], ['function workizApi(key', 'function api(key'], ['function getSql(env) {', 'function getSql(e) {'], ['return { workizApi, ', 'return { ']])
    assert.throws(() => applyPatch(live.replace(from, to)), from)
  assert.throws(() => applyPatch(applyPatch(live)), /already/)
})
