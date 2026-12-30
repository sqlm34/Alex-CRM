// Puts the client signature (src/ClientApproval.tsx and its places in src/App.tsx) into the exact live site bundle of Dec 30, 2026
// (main e0fbb14, assets/index-schedule-day-20261230.js) without a full build. Needs the project's esbuild.
// node scripts/approval-web-patch.mjs <live-index.js> <live-index.css> <output.js> <output.css>
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const live = readFileSync(process.argv[2], 'utf8'), css = readFileSync(process.argv[3], 'utf8')
if (!live.includes('claude_assistant') || live.includes('$approval')) throw Error('not the expected live site, or already patched')
let out = live
const put = (anchor, text) => {
  if (out.split(anchor).length !== 2) throw Error(`expected once: ${anchor.slice(0, 90)}`)
  out = out.replace(anchor, () => text)
}
// The component is compiled from its own source; React, the sheet and the phone bridge are the ones already in the live bundle.
const inLive = {
  react: 'module.exports=_', 'react/jsx-runtime': 'module.exports=W', '@capacitor/core': 'module.exports={Capacitor:qo,registerPlugin:Jo}',
  './crmUi': 'module.exports={Sheet:vt}', './api': `module.exports={
    fetchJobApprovals:async(id,token)=>{if(!q||!token)return null;const r=await fetch(\`\${q}/api/jobs/\${encodeURIComponent(id)}/approval\`,{headers:_a(token),cache:'no-store'});if(r.status===404)return null;if(!r.ok)throw await xa(r,'Unable to load the client signature');return r.json()},
    prepareJobApproval:async(id,diagnosis,first,token)=>{if(!q||!token)throw Error('Please sign in to ask for a signature');const r=await fetch(\`\${q}/api/jobs/\${encodeURIComponent(id)}/approval\`,{method:'POST',headers:{'Content-Type':'application/json',..._a(token)},body:JSON.stringify({diagnosis,first}),cache:'no-store'});if(!r.ok)throw await xa(r,'Unable to prepare the link for the client');return r.json()},
    declineJobApproval:async(id,token)=>{if(!q||!token)throw Error('Please sign in to change the order');const r=await fetch(\`\${q}/api/jobs/\${encodeURIComponent(id)}/approval/decline\`,{method:'POST',headers:_a(token),cache:'no-store'});if(!r.ok)throw await xa(r,'Unable to save the declined quote');return r.json()}}`,
}
for (const known of ['function vt({title:e,note:t,onClose:n,children:r,footer:i,className:a=``}){', 'function _a(e){', 'Jo(`SmsComposer`)', 'qo.isNativePlatform()', 'await xa(r,`Unable to load past orders`)', 'fetch(`${q}/api/past-orders/find`', 'function Ex(e){let t=wx(e);return{id:', 'let Pn=()=>{wn&&(', 'paidCents:dn.paidCents']) {
  if (!live.includes(known)) throw Error(`renamed in the live bundle: ${known}`)
}
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/ClientApproval';export { PenLine } from 'lucide-react'", resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' }, bundle: true, write: false, outdir: 'out', format: 'iife', globalName: '$approval', minify: true, target: 'es2022',
  jsx: 'automatic', legalComments: 'none', charset: 'utf8',
  plugins: [{ name: 'live-parts', setup(b) {
    b.onResolve({ filter: /^(react|react\/jsx-runtime|@capacitor\/core|\.\/crmUi|\.\/api)$/ }, ({ path }) => ({ path, namespace: 'live' }))
    b.onLoad({ filter: /.*/, namespace: 'live' }, ({ path }) => ({ contents: inLive[path], loader: 'js' }))
  } }],
})
const own = outputFiles.find(file => file.path.endsWith('.js')).text.trim()
if (!own.startsWith('var $approval=')) throw Error('unexpected build of the component')
put('var ds=Jo(`SmsComposer`);', `var ds=Jo(\`SmsComposer\`);${own}`)

// The places in the order screen. In the live bundle: e = the order, n = the sign-in, un = its work lines, dn = its totals, wn = full details are loaded.
put(',wn=Qy(e),', ',wn=Qy(e),$cap=$approval.useClientApproval(e,{items:un.map(Ex),totalCents:dn.totalCents,paidCents:dn.paidCents},n,wn,b.find(e=>e.active&&e.name.trim().toLowerCase()===`service call`)?.unitPriceCents||8900,{saveItems:t=>f(e.id,t.map(Ex)),takePayment:()=>Pn(),chooseDay:()=>he(!0)}),')
put('(0,W.jsxs)(`section`,{children:[(0,W.jsx)(`h2`,{children:`Payments`}),e.payments.map(', '(0,W.jsx)($approval.ClientApprovalSection,{approval:$cap}),(0,W.jsxs)(`section`,{children:[(0,W.jsx)(`h2`,{children:`Payments`}),e.payments.map(')
put('(0,W.jsx)(ps,{message:ie}),', '(0,W.jsx)(ps,{message:ie}),(0,W.jsx)($approval.ClientApprovalSheet,{approval:$cap}),')
put('onClick:()=>{te(!1),ve(!0)},children:[(0,W.jsx)(Be,{size:21}),`Invoice`]}),', 'onClick:()=>{te(!1),ve(!0)},children:[(0,W.jsx)(Be,{size:21}),`Invoice`]}),$cap.value&&$cap.canSign?(0,W.jsxs)(`button`,{type:`button`,onClick:()=>{te(!1),$cap.setOpen(`sign`)},children:[(0,W.jsx)($approval.PenLine,{size:21}),`Client signature`]}):null,')
put('(0,W.jsx)(`div`,{className:`ui-chips`,role:`group`,"aria-label":`Payment method`,', '(0,W.jsx)($approval.ClientApprovalHint,{approval:$cap,onOpen:jn}),(0,W.jsx)(`div`,{className:`ui-chips`,role:`group`,"aria-label":`Payment method`,')
put('let n=await g(e.id,Gt,qt);', 'let n=await g(e.id,Gt,qt,$cap.repairMoved(Gt)?`scheduled`:void 0);')
// The new day and the status go to the server in one request.
put('Ut=(e,t,n)=>{let r=f.find(', 'Ut=(e,t,n,$status)=>{let $to=$status?{status:$status}:{},r=f.find(')
put('let o={...r,date:i,window:a};return we.current.add(e)', 'let o={...r,date:i,window:a,...$to};return we.current.add(e)')
put('tC(e,{service_date:i,service_window:a},u)', 'tC(e,{service_date:i,service_window:a,...$to},u)')
put(']}):$n.map((e,t)=>(0,W.jsxs)(`button`,{className:`ui-btn${t===$n.length-1?` go`:``}`', ']}):$approval.approvalSteps($cap,e.status,$n).map((e,t,n)=>(0,W.jsxs)(`button`,{className:`ui-btn${t===n.length-1?` go`:``}`')
put('onAmountChange:a,disabled:o=!1}){', 'onAmountChange:a,disabled:o=!1,agreedCents:$today=0}){')
put('(0,W.jsxs)(`button`,{type:`button`,className:`back-button`,disabled:o,onClick:()=>{a((n/100).toFixed(2)),c([])}', '$today>0&&$today<n?(0,W.jsxs)(`button`,{type:`button`,className:`back-button`,disabled:o,onClick:()=>{a(($today/100).toFixed(2)),c([])},children:[`Agreed for today, `,u($today)]}):null,(0,W.jsxs)(`button`,{type:`button`,className:`back-button`,disabled:o,onClick:()=>{a((n/100).toFixed(2)),c([])}')
put('xt(e),kt(``)},disabled:k}),St===`tap`', 'xt(e),kt(``)},disabled:k,agreedCents:$cap.dueNow}),St===`tap`')
writeFileSync(process.argv[4], out)
writeFileSync(process.argv[5], css + outputFiles.find(file => file.path.endsWith('.css')).text)
console.log('ok, client signature added', live.length, out.length, own.length)
