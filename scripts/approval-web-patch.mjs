// Puts the client signature (src/ClientApproval.tsx and its places in src/App.tsx) into the exact live site bundle of Dec 30, 2026
// (main 3074964, assets/index-claude-20261230.js) without a full build. Needs the project's esbuild.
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
    prepareJobApproval:async(id,diagnosis,token)=>{if(!q||!token)throw Error('Please sign in to ask for a signature');const r=await fetch(\`\${q}/api/jobs/\${encodeURIComponent(id)}/approval\`,{method:'POST',headers:{'Content-Type':'application/json',..._a(token)},body:JSON.stringify({diagnosis}),cache:'no-store'});if(!r.ok)throw await xa(r,'Unable to prepare the link for the client');return r.json()}}`,
}
for (const known of ['function vt({title:e,note:t,onClose:n,children:r,footer:i,className:a=``}){', 'function _a(e){', 'Jo(`SmsComposer`)', 'qo.isNativePlatform()', 'await xa(r,`Unable to load past orders`)', 'fetch(`${q}/api/past-orders/find`']) {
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
put(',wn=Qy(e),', ',wn=Qy(e),$cap=$approval.useClientApproval(e,{items:un,totalCents:dn.totalCents},n,wn),')
put('(0,W.jsxs)(`section`,{children:[(0,W.jsx)(`h2`,{children:`Payments`}),e.payments.map(', '(0,W.jsx)($approval.ClientApprovalSection,{approval:$cap}),(0,W.jsxs)(`section`,{children:[(0,W.jsx)(`h2`,{children:`Payments`}),e.payments.map(')
put('(0,W.jsx)(ps,{message:ie}),', '(0,W.jsx)(ps,{message:ie}),(0,W.jsx)($approval.ClientApprovalSheet,{approval:$cap}),')
put('onClick:()=>{te(!1),ve(!0)},children:[(0,W.jsx)(Be,{size:21}),`Invoice`]}),', 'onClick:()=>{te(!1),ve(!0)},children:[(0,W.jsx)(Be,{size:21}),`Invoice`]}),$cap.value&&dn.totalCents>0?(0,W.jsxs)(`button`,{type:`button`,onClick:()=>{te(!1),$cap.setOpen(!0)},children:[(0,W.jsx)($approval.PenLine,{size:21}),`Client signature`]}):null,')
put('(0,W.jsx)(`div`,{className:`ui-chips`,role:`group`,"aria-label":`Payment method`,', '(0,W.jsx)($approval.ClientApprovalHint,{approval:$cap,onOpen:jn}),(0,W.jsx)(`div`,{className:`ui-chips`,role:`group`,"aria-label":`Payment method`,')
writeFileSync(process.argv[4], out)
writeFileSync(process.argv[5], css + outputFiles.find(file => file.path.endsWith('.css')).text)
console.log('ok, client signature added', live.length, out.length, own.length)
