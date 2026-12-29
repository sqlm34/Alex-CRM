// Adds only the client directory to the exact live Worker bundle (live has code that is not in this branch).
// Usage from repo root: node scripts/clients-live-patch.mjs <live-worker.js> <output.js>; then release output with crm-code-release.py.
// Needs only Node 22.13 or newer, no installed packages.
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const name = 'ClientDirectory20261228'
const live = readFileSync(process.argv[2], 'utf8')
if (live.includes(name)) throw Error('the client directory is already in the live bundle')
for (const helper of ['function getSql(env) {', 'function requireOwner(user) {', 'async function requireAuth(request, sql) {',
  'function json2(body2, request, env, status = 200) {'])
  if (live.split(helper).length !== 2) throw Error(`helper missing, renamed or not unique in the live bundle: ${helper}`)

const start = '    const mcpPath = new URL(request.url).pathname;\n'
const route = '      if (url2.pathname.startsWith("/api/nestwise/")) {\n'
for (const anchor of [start, route]) if (live.split(anchor).length !== 2) throw Error(`anchor not unique: ${anchor.trim()}`)
if (live.slice(live.indexOf(start), live.indexOf(route)).split('    const url2 = new URL(request.url);\n').length !== 2) throw Error('request address renamed in the live bundle')
if (live.includes('"/api/clients"')) throw Error('the live bundle already answers /api/clients')
const hook = `      if (url2.pathname === "/api/clients" || url2.pathname.startsWith("/api/clients/")) {
        const sql = getSql(env);
        const user = await requireAuth(request, sql);
        requireOwner(user);
        const result = await ${name}.clientDirectoryRoute(sql, request, url2.pathname);
        return json2(result.value, request, env, result.status);
      }
`
const plain = stripTypeScriptTypes(readFileSync('worker/clientDirectory.ts', 'utf8')).replace(/\r\n/g, '\n').replace(/^export (?=async |function |const |class )/gm, '')
  .replace(/(\S) {2,}/g, '$1 ').replace(/ +$/gm, '') // blanks left where the types were
if (!plain.includes('crm_clients')) throw Error('unexpected source')
if (/^\s*(import|export)\b/m.test(plain)) throw Error('unsupported import or export in worker/clientDirectory.ts')
const block = `\n// Clients without orders (branch feat/workiz-clients). Owner only, own table.
var ${name} = (() => {
${plain}
return { clientDirectoryRoute };
})();
`
// The Workiz link's own patch script takes everything from its title to the end of the file as the link, so this block goes before it.
const link = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'
if (live.split(link).length > 2) throw Error('the Workiz link is there twice')
let out = live.replace(route, () => hook + route)
out = out.includes(link) ? out.replace(link, () => block + link) : out + block
if (out.replace(hook, () => '').replace(block, () => '') !== live) throw Error('live code changed')
writeFileSync(process.argv[3], out)
console.log('ok, client directory added', live.length, out.length)
