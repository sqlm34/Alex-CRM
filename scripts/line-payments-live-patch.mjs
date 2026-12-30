// Adds what each payment was for (worker/paymentLines.ts and its route) to the exact live Worker bundle, which has code that is in no branch.
// Fits before or after the patches of the client signature and of the part marks. Needs only Node 22.13 or newer:
// node scripts/line-payments-live-patch.mjs <live-worker.js> <output.js>, or --print for the pieces to paste.
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'

const name = 'LinePayments20261230'
const own = stripTypeScriptTypes(readFileSync(new URL('../worker/paymentLines.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^import .*\n/gm, ''))
  .replace(/^export (?=async |function |const )/gm, '').replace(/(\S) {2,}/g, '$1 ').replace(/ +$/gm, '').replace(/\n{3,}/g, '\n\n')
if (/^\s*(import|export)\b/m.test(own)) throw Error('unsupported import or export')

export const block = `\n// Which lines of the work a payment was for (branch claude/line-paid-marks). Own table job_payment_lines, never writes to jobs or payments.
var ${name} = (() => {
${own.trim()}
return { paymentLinesRoute };
})();
`
const route = '      if (url2.pathname.startsWith("/api/nestwise/")) {\n'
const hook = `      const paymentLinesMatch = url2.pathname.match(/^\\/api\\/jobs\\/([^/]+)\\/payment-lines$/);
      if (paymentLinesMatch) {
        const sql = getSql(env);
        const user = await requireAuth(request, sql);
        const result = await ${name}.paymentLinesRoute(sql, request, await requireJobAccess(sql, user, decodeURIComponent(paymentLinesMatch[1])), user.id);
        return json2(result.value, request, env, result.status);
      }
`
export const edits = [[route, hook + route]]
const helpers = ['function getSql(env) {', 'async function requireAuth(request, sql) {', 'async function requireJobAccess(sql, user, jobId) {', 'function json2(body2, request, env, status = 200) {']
// The Workiz link's own patch script takes everything from its title to the end of the file as the link, so this block goes before it.
const link = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'

export function applyPatch(live) {
  if (live.includes(name) || live.includes('job_payment_lines')) throw Error('already in the live bundle')
  for (const text of [...helpers, route, 'void_disposition = $5::text']) if (live.split(text).length !== 2) throw Error(`not found exactly once in the live bundle: ${text.trim().slice(0, 70)}`)
  if (live.split(link).length > 2) throw Error('the Workiz link is there twice')
  const out = live.includes(link) ? live.replace(route, () => hook + route).replace(link, () => block + link) : live.replace(route, () => hook + route) + block
  if (out.replace(block, () => '').replace(hook, () => '') !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') console.log(JSON.stringify({ block, edits, helpers, link }))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyPatch(live)
    writeFileSync(process.argv[3], out)
    console.log('ok, paid lines added', live.length, out.length)
  }
}
