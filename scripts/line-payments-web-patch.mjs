// Puts Paid, Part paid and Refund on the lines of Work and parts (src/LinePayments.tsx, src/useLinePayments.ts and their places in src/App.tsx) into the exact live site files,
// without a build. Made for the site with the client signature of Dec 30, 2026 (index-client-signature-20261230.js); fits before or after the part marks.
// node scripts/line-payments-web-patch.mjs <live-index.js> <live-index.css> <output.js> <output.css>
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require(require.resolve('typescript', { paths: [fileURLToPath(new URL('..', import.meta.url)), '/opt/node-tools'] }))
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const [liveJs, liveCss, newJs, newCss] = process.argv.slice(2)
const live = readFileSync(liveJs, 'utf8'), css = readFileSync(liveCss, 'utf8')
if (live.includes('$paid=') || css.includes('.line-money')) throw Error('already patched')
if (!live.includes('$cap=$approval')) throw Error('the client signature is not in the live bundle')

const api = read('src/api.ts')
const call = name => {
  const from = api.indexOf(`export async function ${name}(`), to = api.indexOf('\n}\n', from) + 3
  if (from < 0 || to < 3) throw Error(`not found in src/api.ts: ${name}`)
  return api.slice(from, to)
}
const plain = (text, name) => ts.transpileModule(text, { fileName: name, compilerOptions: { target: 'ES2022', module: 'ESNext', jsx: 'react-jsx', removeComments: true } }).outputText
  .replace(/^import .*\n/gm, '').replace(/^export (?=async |function |const )/gm, '')
const code = [[read('shared/linePayments.ts'), 'shared.ts'], [['fetchPaymentLines', 'savePaymentLines'].map(call).join('\n'), 'api.ts'], [read('src/useLinePayments.ts'), 'useLinePayments.ts'], [read('src/LinePayments.tsx'), 'LinePayments.tsx']].map(([text, name]) => plain(text, name)).join('')
if (/^\s*(import|export)\b/m.test(code)) throw Error('unsupported import or export')
// React, the sheet, the server address and the sign-in header are the ones already in the live bundle.
const own = `var $paid=(()=>{const {useCallback,useEffect,useId,useMemo,useRef,useState}=_,{jsx:_jsx,jsxs:_jsxs,Fragment:_Fragment}=W,Sheet=vt,apiUrl=q,authHeaders=_a,parseApiError=xa;
${code}return{useLinePayments,LineTags,PaymentAmountFields,PaymentFor,paymentEnd}})();`
for (const known of ['function vt({title:e,note:t,onClose:n,children:r,footer:i,className:a=``}){', 'function _a(e){return e?{Authorization:`Bearer ${e}`}:{}}', 'throw await xa(r,`Unable to load past orders`)', 'fetch(`${q}/api/past-orders/find`',
  'function Ex(e){let t=wx(e);return{id:', 'un=e.financeItems.length?e.financeItems:', 'pn=Sx(dn.paidCents)']) if (!live.includes(known)) throw Error(`renamed in the live bundle: ${known}`)

let out = live
// In the order screen: e = the order, n = the sign-in, un = its work lines, dn = its totals, wn = full details are loaded, k = a payment is being saved.
for (const [anchor, text] of [
  ['function sm(e){let{items:t,catalog:n,', `${own}function sm(e){let{items:t,catalog:n,`],
  ['Tn=zt?.id??``,', '$lines=$paid.useLinePayments(e,un.map(Ex),dn.balanceCents,n,wn),Tn=zt?.id??``,'],
  ['jn(),c(e.id,n/100);return}', 'jn(),$lines.expect(n),c(e.id,n/100);return}'],
  ['await l(e.id,{amountCents:n,method:St,', '$lines.expect(n),await l(e.id,{amountCents:n,method:St,'],
  ['idempotencyKey:At})&&jn()}', 'idempotencyKey:At})?jn():$lines.forget()}'],
  // Work and parts: am = its money format
  ['(0,W.jsx)(`b`,{children:am(e.lineTotalCents??Math.round(e.amount*100))}),(0,W.jsx)(ne,', '(0,W.jsxs)(`span`,{className:`line-money`,children:[(0,W.jsx)(`b`,{children:am(e.lineTotalCents??Math.round(e.amount*100))}),$tags(e.id)]}),(0,W.jsx)(ne,'],
  ['function sm(e){let{items:t,catalog:n,', 'function sm(e){let{tags:$tags,items:t,catalog:n,'],
  ['normalizeItem:Ex,', 'normalizeItem:Ex,tags:e=>(0,W.jsx)($paid.LineTags,{state:$lines.states[e]}),'],
  // Payments
  ['e.reference?` ${e.reference}`:``,e.status===`voided`?`, voided`:``,', 'e.reference?` ${e.reference}`:``,$paid.paymentEnd(e,$lines),'],
  ['(0,W.jsxs)(`small`,{children:[dS(e.createdAt),e.note?`. ${e.note}`:``]})]})', '(0,W.jsxs)(`small`,{children:[dS(e.createdAt),e.note?`. ${e.note}`:``]}),(0,W.jsx)($paid.PaymentFor,{lines:$lines,paymentId:e.id,disabled:k})]})'],
  ['(0,W.jsx)(`p`,{className:`ui-none`,children:`No payments yet`})]})', '(0,W.jsx)(`p`,{className:`ui-none`,children:`No payments yet`}),$lines.problem?(0,W.jsx)(`p`,{role:`alert`,children:$lines.problem}):null]})'],
  // Take payment
  ['(0,W.jsx)(lm,{totalCents:dn.totalCents,paidCents:dn.paidCents,balanceCents:dn.balanceCents,items:un.map(e=>({id:e.id,label:e.label,cents:Ex(e).lineTotalCents||0})),amount:bt,', '(0,W.jsx)($paid.PaymentAmountFields,{lines:$lines,totalCents:dn.totalCents,paidCents:dn.paidCents,amount:bt,'],
  ['disabled:k,agreedCents:$cap.dueNow})', 'disabled:k,agreedCents:$cap.dueNow,agreedIds:$cap.value?.signed[0]?.first})'],
]) {
  if (out.split(anchor).length !== 2) throw Error(`expected once, found ${out.split(anchor).length - 1}: ${anchor.slice(0, 90)}`)
  out = out.replace(anchor, () => text)
}
writeFileSync(newJs, out)
writeFileSync(newCss, css + read('src/LinePayments.css'))
console.log('ok, paid lines added', live.length, out.length, own.length)
