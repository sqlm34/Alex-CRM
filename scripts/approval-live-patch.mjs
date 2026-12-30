// Adds the client signature (worker/clientApproval.ts and its two routes) to the exact live Worker bundle, which has code that is in no branch.
// Usage from repo root: node scripts/approval-live-patch.mjs <live-worker.js> <output.js>, or --print for the pieces to paste. Needs Node 22.13 or newer and the project's esbuild.
// Every piece is one line: the Cloudflare editor indents typed lines by itself, so many lines would not stay as they are here.
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { transformSync } from 'esbuild'

const name = 'ClientApproval20261230'
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const plain = text => stripTypeScriptTypes(text.replace(/^import .*\n/gm, '')).replace(/^export (?=async |function |const |class )/gm, '')
  .replace(/(\S) {2,}/g, '$1 ').replace(/ +$/gm, '').replace(/\n{3,}/g, '\n\n') // blanks left where the types were
const index = read('worker/index.ts')
const piece = start => {
  const from = index.indexOf(start), to = index.indexOf('\n}\n', from) + 3
  if (from < 0 || to < 3 || index.split(start).length !== 2) throw Error(`not found in worker/index.ts: ${start}`)
  return index.slice(from, to)
}
const own = [read('shared/clientApproval.ts'), read('worker/clientApproval.ts'), piece('function approvalDeps('), piece('async function sendApprovalPush(')].map(plain).join('\n')
if (/^\s*(import|export)\b/m.test(own)) throw Error('unsupported import or export')

// The only line breaks left after this are inside SQL texts, where a space means the same.
const oneLine = code => transformSync(code, { minifyWhitespace: true, charset: 'utf8', legalComments: 'none', target: 'es2022' }).code.trim().replace(/\s*\n\s*/g, ' ')
const packed = oneLine(`var ${name} = (() => {\n${own.trim()}\nreturn { publicApprovalRoute, staffApprovalRoute, approvalDeps, sendApprovalPush };\n})();`)
if (/[^\x20-\x7e]/.test(packed)) throw Error('unexpected character in the packed block')

/** Goes into the empty line before the Workiz link. The source is in the branch claude/client-approval-signature. */
export const block = packed
const route = '      if (url2.pathname.startsWith("/api/nestwise/")) {\n'
const hook = `      if (url2.pathname.startsWith("/api/public/approval/")) { const sql = getSql(env); const result = await ${name}.publicApprovalRoute(${name}.approvalDeps(sql), request, url2.pathname); if (result.signed) ctx.waitUntil(${name}.sendApprovalPush(env, result.signed).catch(() => console.error("Signature notice failed"))); return json2(result.value, request, env, result.status); } const approvalMatch = url2.pathname.match(/^\\/api\\/jobs\\/([^/]+)\\/approval(\\/decline)?$/); if (approvalMatch) { const sql = getSql(env); const user = await requireAuth(request, sql); const job = await requireJobAccess(sql, user, decodeURIComponent(approvalMatch[1])); const result = await ${name}.staffApprovalRoute(${name}.approvalDeps(sql), request, job, user.id, () => invoiceOrderNumber(sql, user, job), Boolean(approvalMatch[2])); return json2(result.value, request, env, result.status); }`
export const edits = [
  [route, hook + route],
  ["where ($2::text = 'created' and users.role = 'owner')", "where ($2::text = 'created' and users.role = 'owner') or ($2::text = 'signed' and users.role = 'owner')"],
]
const helpers = ['function getSql(env) {', 'async function requireAuth(request, sql) {', 'async function requireJobAccess(sql, user, jobId) {', 'function json2(body2, request, env, status = 200) {',
  'async function invoiceOrderNumber(sql, user, job) {', 'function normalizeFinanceItems(value) {', 'function invoiceTotal(job) {', 'function paymentsTotal(payments) {', 'function dollarsToCents(value) {', 'function formatMoney(value) {', 'async function sendJobPush(env, {']
// The Workiz link's own patch script takes everything from its title to the end of the file as the link, so this block goes before it.
const link = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'

export function applyPatch(live) {
  if (live.includes(name) || live.includes('job_approvals')) throw Error('already in the live bundle')
  for (const text of [...helpers, ...edits.map(([find]) => find)]) if (live.split(text).length !== 2) throw Error(`not found exactly once in the live bundle: ${text.trim().slice(0, 70)}`)
  if (live.split(link).length > 2) throw Error('the Workiz link is there twice')
  let out = live
  for (const [find, replace] of edits) out = out.replace(find, () => replace)
  out = out.includes(link) ? out.replace(link, () => block + link) : out + block
  let back = out.replace(block, () => '')
  for (const [find, replace] of edits) back = back.replace(replace, () => find)
  if (back !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') console.log(JSON.stringify({ block, edits, helpers, link }))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyPatch(live)
    writeFileSync(process.argv[3], out)
    console.log('ok, client signature added', live.length, out.length)
  }
}
