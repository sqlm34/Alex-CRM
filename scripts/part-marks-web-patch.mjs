// Puts the marks Ordered and Got Parts (src/PartMarks.tsx and its places in src/App.tsx) into the exact live site files, without a build.
// First made for the bundle of Dec 30, 2026 (index-schedule-day-20261230.js). It also fits after or before the patches of the client signature
// and of the computer layout: node scripts/part-marks-web-patch.mjs <live-index.js> <live-index.css> <output.js> <output.css>
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require(require.resolve('typescript', { paths: [fileURLToPath(new URL('..', import.meta.url)), '/opt/node-tools'] }))
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const [liveJs, liveCss, newJs, newCss] = process.argv.slice(2)
const live = readFileSync(liveJs, 'utf8'), css = readFileSync(liveCss, 'utf8')
if (live.includes('$marks') || css.includes('.part-marks')) throw Error('already patched')

const api = read('src/api.ts')
const call = name => {
  const from = api.indexOf(`export async function ${name}(`), to = api.indexOf('\n}\n', from) + 3
  if (from < 0 || to < 3) throw Error(`not found in src/api.ts: ${name}`)
  return api.slice(from, to)
}
const plain = (text, name) => ts.transpileModule(text, { fileName: name, compilerOptions: { target: 'ES2022', module: 'ESNext', jsx: 'react-jsx', removeComments: true } }).outputText
  .replace(/^import .*\n/gm, '').replace(/^export (?=async |function |const )/gm, '')
const code = [[['fetchPartMarks', 'savePartMark'].map(call).join('\n'), 'api.ts'], [read('src/partMarksStore.ts'), 'store.ts'], [read('src/PartMarks.tsx'), 'PartMarks.tsx']].map(([text, name]) => plain(text, name)).join('')
if (/^\s*(import|export)\b/m.test(code)) throw Error('unsupported import or export')
// React, the server address and the sign-in header are the ones already in the live bundle.
const own = `var $marks=(()=>{const {useEffect,useState,useSyncExternalStore}=_,{jsx:_jsx,jsxs:_jsxs,Fragment:_Fragment}=W,apiUrl=q,authHeaders=_a,parseApiError=xa;
${code}return{usePartMarksSync,PartMarkTags,PartMarkButtons}})();`
for (const known of ['function _a(e){return e?{Authorization:`Bearer ${e}`}:{}}', 'throw await xa(r,`Unable to load past orders`)', 'fetch(`${q}/api/past-orders/find`', '[c,l]=Qb(),u=c?.token,']) if (!live.includes(known)) throw Error(`renamed in the live bundle: ${known}`)

let out = live
for (const [anchor, text] of [
  ['function Qb(){', `${own}function Qb(){`],
  // App: u = the sign-in
  ['[$view,$setView]=(0,_.useState)(``),', '[$view,$setView]=(0,_.useState)(``),$marksOn=$marks.usePartMarksSync(u),'],
  // The open order: e = the order, n = the sign-in
  ['(0,W.jsx)(oe,{size:22}),`ETA`]})]})', '(0,W.jsx)(oe,{size:22}),`ETA`]})]}),(0,W.jsx)($marks.PartMarkButtons,{jobId:e.id,token:n},e.id)'],
  // Upcoming, History, the orders of a client
  ['(0,W.jsx)(`span`,{className:`ui-tag booking-source-badge`,children:Vp(t)})', '(0,W.jsx)($marks.PartMarkTags,{jobId:t.id}),(0,W.jsx)(`span`,{className:`ui-tag booking-source-badge`,children:Vp(t)})'],
  ['(0,W.jsxs)(`small`,{children:[Vp(e),`, `,hx(e)]})]})', '(0,W.jsxs)(`small`,{children:[Vp(e),`, `,hx(e)]}),(0,W.jsx)($marks.PartMarkTags,{jobId:e.id})]})'],
  ['`, #`,t.get(e.id)||e.id]})]}),', '`, #`,t.get(e.id)||e.id]}),(0,W.jsx)($marks.PartMarkTags,{jobId:e.id})]}),'],
]) {
  if (out.split(anchor).length !== 2) throw Error(`expected once, found ${out.split(anchor).length - 1}: ${anchor.slice(0, 90)}`)
  out = out.replace(anchor, () => text)
}
writeFileSync(newJs, out)
writeFileSync(newCss, css + read('src/PartMarks.css'))
console.log('ok, part marks added', live.length, out.length, own.length)
