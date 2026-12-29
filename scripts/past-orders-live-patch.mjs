// Adds only the past orders from Workiz to the exact live Worker bundle (live has code that is not in this branch).
// Usage from repo root: node scripts/past-orders-live-patch.mjs <live-worker.js> <output.js>; then release output with crm-code-release.py.
// Needs only Node 22.13 or newer, no installed packages.
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const name = 'PastOrders20261229'
const live = readFileSync(process.argv[2], 'utf8')
if (live.includes(name)) throw Error('the past orders are already in the live bundle')
for (const helper of ['function getSql(env) {', 'function requireOwner(user) {', 'async function requireAuth(request, sql) {',
  'function json2(body2, request, env, status = 200) {'])
  if (live.split(helper).length !== 2) throw Error(`helper missing, renamed or not unique in the live bundle: ${helper}`)

const start = '    const mcpPath = new URL(request.url).pathname;\n'
const route = '      if (url2.pathname.startsWith("/api/nestwise/")) {\n'
for (const anchor of [start, route]) if (live.split(anchor).length !== 2) throw Error(`anchor not unique: ${anchor.trim()}`)
if (live.slice(live.indexOf(start), live.indexOf(route)).split('    const url2 = new URL(request.url);\n').length !== 2) throw Error('request address renamed in the live bundle')
if (live.includes('"/api/past-orders"')) throw Error('the live bundle already answers /api/past-orders')
const hook = `      if (url2.pathname === "/api/past-orders" || url2.pathname.startsWith("/api/past-orders/")) {
        const sql = getSql(env);
        const user = await requireAuth(request, sql);
        requireOwner(user);
        const result = await ${name}.pastOrdersRoute(sql, request, url2.pathname, env.WORKIZ_API_KEY);
        return json2(result.value, request, env, result.status);
      }
`
const plain = stripTypeScriptTypes(readFileSync('worker/pastOrders.ts', 'utf8')).replace(/\r\n/g, '\n').replace(/^export (?=async |function |const |class )/gm, '')
  .replace(/(\S) {2,}/g, '$1 ').replace(/ +$/gm, '') // blanks left where the types were
if (!plain.includes('crm_past_orders')) throw Error('unexpected source')
if (/^\s*(import|export)\b/m.test(plain)) throw Error('unsupported import or export in worker/pastOrders.ts')
const block = `\n// Past orders from Workiz (branch feat/workiz-history). Owner only, own table, reads Workiz, never writes to it.
var ${name} = (() => {
${plain}
return { pastOrdersRoute };
})();
`
// The Workiz link's own patch script takes everything from its title to the end of the file as the link, so this block goes before it.
const link = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'
if (live.split(link).length > 2) throw Error('the Workiz link is there twice')
let out = live.replace(route, () => hook + route)
out = out.includes(link) ? out.replace(link, () => block + link) : out + block
if (out.replace(hook, () => '').replace(block, () => '') !== live) throw Error('live code changed')
writeFileSync(process.argv[3], out)
console.log('ok, past orders added', live.length, out.length)
