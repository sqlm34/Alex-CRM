// Adds worker/quietDb.ts (the database sleeps when there is nothing to do) to the exact live Worker bundle, which has code that is in no branch.
// Needs only the TypeScript library. Every piece is one line, because the Cloudflare editor indents typed lines by itself:
// node scripts/quiet-db-live-patch.mjs <live-worker.js> <output.js>, or --print for the pieces to paste.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require(require.resolve('typescript', { paths: [fileURLToPath(new URL('..', import.meta.url)), '/opt/node-tools'] }))
const name = 'QuietDb20270101', linkName = 'WorkizSync20261227'
const own = ts.transpileModule(readFileSync(new URL('../worker/quietDb.ts', import.meta.url), 'utf8'), { compilerOptions: { target: 'ES2022', module: 'ESNext', removeComments: true } }).outputText
  .replace(/^export (?=async |function |const )/gm, '').replace(/^export \{\s*\};?\n/gm, '')
if (/^\s*(import|export)\b|\/\/|\/\*/m.test(own)) throw Error('unsupported import, export or comment')
// Statements end with semicolons and the line breaks inside SQL texts mean the same as a space.
const oneLine = code => code.trim().replace(/\s*\n\s*/g, ' ')

/** Goes at the end of the line before the Workiz link. */
export const block = oneLine(`var ${name} = (() => {\n${own}\nreturn { openQuietly, noteChange };\n})();`)
const scheduled = '  async scheduled(_event, env, ctx) {\n    env = nestwiseEnvironment(env);\n'
const queue = `    ${linkName}.queueWorkizSync(request, env, ctx, () => getSql(env));\n`
const gate = `    ` + oneLine(`const quietly = await ${name}.openQuietly(env, ctx, () => getSql(env), ${linkName}.workizApi, calendarConnected(env));
if (!quietly) return;
ctx = quietly;`) + '\n'
const note = `    ${name}.noteChange(request, env, ctx);\n`
if (/[^\x20-\x7e]/.test(block + gate.trim() + note.trim())) throw Error('unexpected character')
export const edits = [[scheduled, scheduled + gate], [queue, queue + note]]
const link = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'
/** Each has to be in the live bundle exactly once. */
export const needed = [scheduled, queue, link, 'function getSql(env) {', `var ${linkName} = (() => {`, 'calendarConnected = (env) =>', 'function workizApi(key, fetcher']

export function applyPatch(live) {
  if (live.includes('openQuietly')) throw Error('already in the live bundle')
  for (const text of needed) if (live.split(text).length !== 2) throw Error(`not found exactly once in the live bundle: ${text.trim().slice(0, 80)}`)
  if (!/return \{[^}]*\bworkizApi\b[^}]*\};?\s*\}\)\(\);\s*$/.test(live)) throw Error('the Workiz link does not hand out workizApi')
  let out = live
  for (const [from, to] of edits) out = out.replace(from, () => to)
  out = out.replace(link, () => block + link)
  if (out.replace(block, () => '').replace(gate, () => '').replace(note, () => '') !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') console.log(JSON.stringify({ block, edits, needed, link }))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyPatch(live)
    writeFileSync(process.argv[3], out)
    console.log('ok, quiet database added', live.length, out.length)
  }
}
