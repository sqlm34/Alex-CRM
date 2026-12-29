// Adds only the Workiz link to the exact live Worker bundle (live has code that is not in this branch).
// Usage from repo root: node scripts/workiz-sync-live-patch.mjs <live-worker.js> <output.js>; then release output with crm-code-release.py.
// Needs only Node 22.13 or newer, no installed packages.
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const name = 'WorkizSync20261227'
const title = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'
const given = readFileSync(process.argv[2], 'utf8')
// A bundle that already has the link is taken back to the code without it first, so the new link replaces the old one.
const installed = given.includes(name)
if (installed && (given.split(title).length !== 2 || !given.trimEnd().endsWith('\n})();'))) throw Error('the installed link is not where it is expected')
let live = installed ? given.slice(0, given.indexOf(title)) : given
// Names as they are in the live bundle (read Dec 27): the reply helper is json2, because json is a different function there,
// and the request address is url2. Full signatures, so a namesake can't be taken for the right helper.
for (const helper of ['function getSql(env) {', 'function requireOwner(user) {', 'async function requireAuth(request, sql) {',
  'function json2(body2, request, env, status = 200) {'])
  if (live.split(helper).length !== 2) throw Error(`helper missing, renamed or not unique in the live bundle: ${helper}`)

const cron = '    ctx.waitUntil(processBookingNotifications(env).catch(() => console.error("Booking notification processing failed")));\n'
const start = '    const mcpPath = new URL(request.url).pathname;\n'
const route = '      if (url2.pathname.startsWith("/api/nestwise/")) {\n'
const hooks = [
  [cron, `    if (env.WORKIZ_API_KEY) ctx.waitUntil(${name}.safelySyncWorkiz(getSql(env), env));\n`, 'after'],
  [start, `    ${name}.queueWorkizSync(request, env, ctx, () => getSql(env));\n`, 'before'],
  [route, `      if (url2.pathname === "/api/workiz-sync" && (request.method === "GET" || request.method === "POST")) {
        const sql = getSql(env);
        const user = await requireAuth(request, sql);
        requireOwner(user);
        if (request.method === "POST") {
          const { mode } = await request.json();
          if (mode !== "off" && mode !== "observe" && mode !== "live") return json2({ error: "Mode must be off, observe or live" }, request, env, 400);
          if (mode !== "off" && !env.WORKIZ_API_KEY) return json2({ error: "WORKIZ_API_KEY is not set" }, request, env, 409);
          await ${name}.setWorkizMode(sql, mode);
          if (mode !== "off") await ${name}.safelySyncWorkiz(sql, env);
        }
        return json2({ keySet: Boolean(env.WORKIZ_API_KEY), ...await ${name}.workizStatus(sql) }, request, env);
      }
`, 'before'],
]
if (installed) {
  for (const [, code] of hooks) {
    if (live.split(code).length !== 2) throw Error('the installed link was changed by hand')
    live = live.replace(code, () => '')
  }
  if (live.includes(name)) throw Error('the installed link has unknown parts')
}
for (const [anchor] of hooks) if (live.split(anchor).length !== 2) throw Error(`anchor not unique: ${anchor.trim()}`)
let out = live
// url2 is declared in several places, so it has to be the one between the start of fetch and the route.
if (live.slice(live.indexOf(start), live.indexOf(route)).split('    const url2 = new URL(request.url);\n').length !== 2) throw Error('request address renamed in the live bundle')
for (const [anchor, code, side] of hooks) {
  out = out.replace(anchor, () => side === 'after' ? anchor + code : code + anchor)
}
let restored = out
for (const [, code] of hooks) restored = restored.replace(code, () => '')
if (restored !== live) throw Error('live code changed')
// The link and the shared helpers it imports, as one closed block, so no name can clash with the live code.
const files = ['shared/serviceWindows.ts', 'shared/booking-text.ts', 'shared/receptionist-postal.ts', 'worker/blockedClients.ts', 'worker/workizSync.ts']
const names = new Set()
const exported = []
const parts = files.map(file => {
  const code = stripTypeScriptTypes(readFileSync(file, 'utf8')).replace(/\r\n/g, '\n')
  for (const [, from] of code.matchAll(/^import .* from '(.+)'$/gm))
    if (!files.some(other => from.endsWith(other.replace(/^(shared|worker)\//, '').replace('.ts', '')))) throw Error(`unexpected import in ${file}: ${from}`)
  for (const [, declared] of code.matchAll(/^(?:export )?(?:async )?(?:function|const|let|class) ([\w$]+)/gm)) {
    if (names.has(declared)) throw Error(`name used twice: ${declared}`)
    names.add(declared)
  }
  if (file.startsWith('worker/')) for (const [, declared] of code.matchAll(/^export (?:async )?(?:function|const|class) ([\w$]+)/gm)) exported.push(declared)
  const plain = code.replace(/^import .* from '.+'$/gm, '').replace(/^export (?=async |function |const |class )/gm, '')
  if (/^\s*(import|export)\b/m.test(plain)) throw Error(`unsupported import or export in ${file}`)
  return plain
})
for (const [, used] of hooks.map(hook => hook[1]).join('').matchAll(new RegExp(`${name}\\.(\\w+)`, 'g')))
  if (!exported.includes(used)) throw Error(`missing in the link: ${used}`)
writeFileSync(process.argv[3], `${out}${title} Inert without WORKIZ_API_KEY and an owner-chosen mode.
var ${name} = (() => {
${parts.join('\n')}
return { ${exported.join(', ')} };
})();
`)
console.log(installed ? 'ok, link replaced' : 'ok, link added', live.length, out.length)
