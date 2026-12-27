// Adds only the Workiz link to the exact live Worker bundle (live has code that is not in this branch).
// Usage from repo root: node scripts/workiz-sync-live-patch.mjs <live-worker.js> <output.js>; then release output with crm-code-release.py.
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'

const name = 'WorkizSync20261227'
const live = readFileSync(process.argv[2], 'utf8')
if (live.includes(name)) throw Error('already patched')
for (const helper of ['function getSql(env', 'function requireOwner(', 'async function requireAuth(', 'function json('])
  if (!live.includes(helper)) throw Error(`helper renamed in the live bundle: ${helper}`)

const cron = '    ctx.waitUntil(processBookingNotifications(env).catch(() => console.error("Booking notification processing failed")));\n'
const start = '    const mcpPath = new URL(request.url).pathname;\n'
const route = '      if (url.pathname.startsWith("/api/nestwise/")) {\n'
const hooks = [
  [cron, `    if (env.WORKIZ_API_KEY) ctx.waitUntil(${name}.safelySyncWorkiz(getSql(env), env));\n`, 'after'],
  [start, `    ${name}.queueWorkizSync(request, env, ctx, () => getSql(env));\n`, 'before'],
  [route, `      if (url.pathname === "/api/workiz-sync" && (request.method === "GET" || request.method === "POST")) {
        const sql = getSql(env);
        const user = await requireAuth(request, sql);
        requireOwner(user);
        if (request.method === "POST") {
          const { mode } = await request.json();
          if (mode !== "off" && mode !== "observe" && mode !== "live") return json({ error: "Mode must be off, observe or live" }, request, env, 400);
          if (mode !== "off" && !env.WORKIZ_API_KEY) return json({ error: "WORKIZ_API_KEY is not set" }, request, env, 409);
          await ${name}.setWorkizMode(sql, mode);
          if (mode !== "off") await ${name}.safelySyncWorkiz(sql, env);
        }
        return json({ keySet: Boolean(env.WORKIZ_API_KEY), ...await ${name}.workizStatus(sql) }, request, env);
      }
`, 'before'],
]
let out = live
for (const [anchor, code, side] of hooks) {
  if (live.split(anchor).length !== 2) throw Error(`anchor not unique: ${anchor.trim()}`)
  out = out.replace(anchor, () => side === 'after' ? anchor + code : code + anchor)
}
let restored = out
for (const [, code] of hooks) restored = restored.replace(code, () => '')
if (restored !== live) throw Error('live code changed')
const bundle = await build({ entryPoints: ['worker/workizSync.ts'], bundle: true, format: 'iife', globalName: name, target: 'es2022', write: false })
writeFileSync(process.argv[3], `${out}\n// CRM <-> Workiz link (branch feat/workiz-sync). Inert without WORKIZ_API_KEY and an owner-chosen mode.\n${bundle.outputFiles[0].text.replace('"use strict";\n', '')}`)
console.log('ok', live.length, out.length)
