// The number on Calls: only calls that came after the last look (worker/receptionist/calls-seen.ts and routes.ts on this branch).
// Two one-line replacements for the live Worker bundle (base: 11466be8), for Find and Replace in Cloudflare's editor.
// Usage from repo root: node scripts/calls-badge-live-patch.mjs <live-worker.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'

const source = stripTypeScriptTypes(readFileSync(new URL('../worker/receptionist/calls-seen.ts', import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^(type|\/\/) .*$/gm, ''))
export const functions = source.replace(/\/\*\*.*?\*\//gs, '').replaceAll('export ', '').replace(/\s*\n\s*/g, ' ').replace(/ {2,}/g, ' ').trim()
const route = 'async function receptionistRoute(request, env, deps) {'
export const edits = [
  [route, `${functions} ${route}`],
  ['return response(stats);', 'return response({ ...stats, new_calls: await newCalls(sql, actor || "") }); } if (path2 === "/calls-seen" && request.method === "POST") { const input2 = object2(JSON.parse(await limitedBody(request, 1024))); exactKeys(input2, ["call_id"]); return response(await markCallsSeen(sql, actor || "", input2.call_id));'],
]
export function applyPatch(live) {
  if (/newCalls|markCallsSeen|receptionist_calls_seen/.test(live)) throw Error('already in the live bundle')
  let out = live
  for (const [find, replace] of edits) {
    if (out.split(find).length !== 2) throw Error(`not found exactly once in the live bundle: ${find.slice(0, 60)}`)
    out = out.replace(find, () => replace)
  }
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2]) writeFileSync(process.argv[3], applyPatch(readFileSync(process.argv[2], 'utf8')))
  else for (const [find, replace] of edits) console.log(`FIND\n${find}\nREPLACE\n${replace}\n`)
}
