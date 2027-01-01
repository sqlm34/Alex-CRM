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

/** Goes at the end of the line before the Workiz link, or at the end of a bundle that was built with the link inside. */
export const block = oneLine(`var ${name} = (() => {\n${own}\nreturn { openQuietly, noteChange };\n})();`)
const scheduled = '  async scheduled(_event, env, ctx) {\n    env = nestwiseEnvironment(env);\n'
const link = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'
const queueFor = own => `    ${own}queueWorkizSync(request, env, ctx, () => getSql(env));\n`
const gateFor = own => '    ' + oneLine(`const quietly = await ${name}.openQuietly(env, ctx, () => getSql(env), ${own}workizApi, calendarConnected(env));
if (!quietly) return;
ctx = quietly;`) + '\n'
const note = `    ${name}.noteChange(request, env, ctx);\n`
export const editsFor = own => [[scheduled, scheduled + gateFor(own)], [queueFor(own), queueFor(own) + note]]
if (/[^\x20-\x7e]/.test(block + gateFor(`${linkName}.`).trim() + note.trim())) throw Error('unexpected character')
/** Each has to be in the live bundle exactly once (seen in the live code on Jan 1, 2027). */
export const helpers = [/function getSql\(env\) \{/g, /calendarConnected = (?:\/\* @__PURE__ \*\/ __name\()?\(?env\d*\)? ?=>/g, /function workizApi\(key/g]

export function applyPatch(live) {
  if (live.includes('openQuietly')) throw Error('already in the live bundle')
  const added = live.includes(link), own = added ? `${linkName}.` : ''
  for (const text of [scheduled, queueFor(own), ...(added ? [link, `var ${linkName} = (() => {`] : [])]) if (live.split(text).length !== 2) throw Error(`not found exactly once in the live bundle: ${text.trim().slice(0, 80)}`)
  for (const helper of helpers) if (live.match(helper)?.length !== 1) throw Error(`helper missing, renamed or not unique in the live bundle: ${helper}`)
  if (added && !/return \{[^}]*\bworkizApi\b[^}]*\};?\s*\}\)\(\);\s*$/.test(live)) throw Error('the Workiz link does not hand out workizApi')
  let out = live
  for (const [from, to] of editsFor(own)) out = out.replace(from, () => to)
  out = added ? out.replace(link, () => block + link) : out + block
  if (out.replace(block, () => '').replace(gateFor(own), () => '').replace(note, () => '') !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') console.log(JSON.stringify({ block, edits: editsFor(`${linkName}.`), link }))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyPatch(live)
    writeFileSync(process.argv[3], out)
    console.log('ok, quiet database added', live.length, out.length)
  }
}
