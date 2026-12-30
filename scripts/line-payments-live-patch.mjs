// Adds what each payment was for (worker/paymentLines.ts and its route) to the exact live Worker bundle, which has code that is in no branch.
// Fits before or after the patches of the client signature and of the part marks. Needs only the TypeScript library.
// Every piece is one line, because the Cloudflare editor indents typed lines by itself:
// node scripts/line-payments-live-patch.mjs <live-worker.js> <output.js>, or --print for the pieces to paste.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require(require.resolve('typescript', { paths: [fileURLToPath(new URL('..', import.meta.url)), '/opt/node-tools'] }))
const name = 'LinePayments20261230'
const own = ts.transpileModule(readFileSync(new URL('../worker/paymentLines.ts', import.meta.url), 'utf8'), { compilerOptions: { target: 'ES2022', module: 'ESNext', removeComments: true } }).outputText
  .replace(/^export (?=async |function |const )/gm, '').replace(/^export \{\s*\};?\n/gm, '')
if (/^\s*(import|export)\b|\/\/|\/\*/m.test(own)) throw Error('unsupported import, export or comment')
// The line breaks taken out of SQL texts mean the same as a space.
const oneLine = code => code.trim().replace(/\s*\n\s*/g, ' ')

/** Goes at the end of the line before the Workiz link. The source is in the branch claude/line-paid-marks. */
export const block = oneLine(`var ${name} = (() => {\n${own}\nreturn { paymentLinesRoute };\n})();`)
const route = '      if (url2.pathname.startsWith("/api/nestwise/")) {\n'
const hook = '      ' + oneLine(`const paymentLinesMatch = url2.pathname.match(/^\\/api\\/jobs\\/([^/]+)\\/payment-lines$/);
if (paymentLinesMatch) {
  const sql = getSql(env);
  const user = await requireAuth(request, sql);
  const result = await ${name}.paymentLinesRoute(sql, request, await requireJobAccess(sql, user, decodeURIComponent(paymentLinesMatch[1])), user.id);
  return json2(result.value, request, env, result.status);
}`)
if (/[^\x20-\x7e]/.test(block + hook)) throw Error('unexpected character')
export const edits = [[route, hook + route]]
const helpers = ['function getSql(env) {', 'async function requireAuth(request, sql) {', 'async function requireJobAccess(sql, user, jobId) {', 'function json2(body2, request, env, status = 200) {']
// The Workiz link's own patch script takes everything from its title to the end of the file as the link, so this block goes before it.
const link = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'

export function applyPatch(live) {
  if (live.includes(name) || live.includes('job_payment_lines')) throw Error('already in the live bundle')
  // The last text: the live server keeps what happened to a voided payment.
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
