// Puts the client directory (same change as src/App.tsx, src/api.ts on this branch) into the exact live site bundle of Dec 27, 2026
// (main 6979633, assets/index-DgImxxLK.js), without a build: node scripts/clients-web-patch.mjs <live-index.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'

const live = readFileSync(process.argv[2], 'utf8')
if (live.includes('$cd')) throw Error('already patched, or the name is taken')
let out = live
const put = (anchor, text) => {
  if (out.split(anchor).length !== 2) throw Error(`anchor not unique: ${anchor.slice(0, 80)}`)
  out = out.replace(anchor, () => text)
}
const before = (anchor, text) => put(anchor, text + anchor)
const digits = 'function $cdPhone(e){let t=e.replace(/\\D/g,``),n=t.length===11&&t.startsWith(`1`)?t.slice(1):t;return n.length===10?n:``}'
// api.ts
before('async function Aa(e,t,n=!1){let r=await fetch(`${q}/api/jobs`,', digits
  + 'async function $cdLoad(e){if(!e)return[];let t=await fetch(`${q}/api/clients`,{headers:_a(e),cache:`no-store`});if(t.status===404)return[];if(!t.ok)throw await xa(t,`Unable to load clients`);return t.json()}'
  + 'async function $cdSave(e,t){let n=await fetch(`${q}/api/clients/${encodeURIComponent(e.id)}`,{method:`PATCH`,headers:{"Content-Type":`application/json`,..._a(t)},body:JSON.stringify({customer:e.customer,phone:e.phone,email:e.email,address:e.address})});if(!n.ok)throw await xa(n,`Unable to save client`);return n.json()}'
  + 'function $cdJob(e){return{id:e.id,customer:e.customer,phone:e.phone,email:e.email,address:e.address,appliance:``,issue:``,details:``,jobText:``,date:``,window:``,status:`complete`,invoice:0,paid:!1,financeItems:[],payments:[],lat:39.7684,lng:-86.1581,detailsLoaded:!0}}')
// App
put('ut=c?.user.role===`owner`,', 'ut=c?.user.role===`owner`,[$cdList,$cdSet]=(0,_.useState)([]),'
  + '$cdFree=(0,_.useMemo)(()=>{let e=new Set(f.map(e=>$cdPhone(e.phone)).filter(Boolean));return $cdList.filter(t=>!e.has($cdPhone(t.phone)))},[$cdList,f]),'
  + '$cdAll=(0,_.useMemo)(()=>[...f,...$cdFree],[$cdFree,f]),$cdOne=$cdList.find(e=>e.id===h),')
put('(0,_.useEffect)(()=>{f.some(e=>e.id===h)||g(', '(0,_.useEffect)(()=>{let e=!1;if(!u||!ut){$cdSet([]);return}return $cdLoad(u).then(t=>{e||$cdSet(t.map($cdJob))}).catch(()=>void 0),()=>{e=!0}},[u,ut]),(0,_.useEffect)(()=>{h.startsWith(`client:`)||f.some(e=>e.id===h)||g(')
put('Ht=(e,t,n)=>{if(we.current.add(e),', 'Ht=(e,t,n)=>{if(e.startsWith(`client:`)){$cdSet(r=>r.map(r=>r.id===e?{...r,[t]:n}:r));return}if(we.current.add(e),')
put('Kt=e=>{let t=f.find(t=>t.id===e);', 'Kt=e=>{let n=$cdList.find(t=>t.id===e);if(n){$cdSave(n,u).then(()=>K({type:`success`,message:`Client saved`,detail:`${n.customer} updated`})).catch(e=>K({type:`error`,message:`Unable to save client`,detail:AS(e)}));return}let t=f.find(t=>t.id===e);')
put('(0,W.jsx)($S,{jobs:f,', '(0,W.jsx)($S,{jobs:f,directory:$cdFree,')
put('(0,W.jsx)(eC,{jobs:f,orderNumbers:$e,client:at,', '(0,W.jsx)(eC,{jobs:f,orderNumbers:$e,client:$cdOne??at,')
for (const rest of ['value:V.customer,', 'field:`phone`,value:V.phone,', 'field:`address`,value:V.address,']) put(`(0,W.jsx)(QS,{jobs:f,${rest}`, `(0,W.jsx)(QS,{jobs:$cdAll,${rest}`)
// Clients page
put('function $S({jobs:e,drafts:t,', 'function $S({jobs:e,directory:$cdRows,drafts:t,')
put('p=new Map;for(let e of[...d].sort((e,t)=>_x(t).localeCompare(_x(e)))){let t=yp(e);p.has(t)||', '$cdSeen=$cdRows.filter(e=>u.every(t=>`${e.customer} ${e.phone} ${$cdPhone(e.phone)} ${e.email||``} ${e.address}`.toLowerCase().includes(t))),p=new Map;for(let e of[...d].sort((e,t)=>_x(t).localeCompare(_x(e)))){let t=yp(e);p.has(t)||')
put('new Set([...p.keys(),...f.map(yp)]).size,` clients`', 'new Set([...p.keys(),...f.map(yp)]).size+$cdSeen.length,` clients`')
put('!d.length&&!f.length?(0,W.jsx)(`p`,{className:`ui-none`,children:`No matching clients`})', '!d.length&&!f.length&&!$cdSeen.length?(0,W.jsx)(`p`,{className:`ui-none`,children:`No matching clients`})')
put(',(0,W.jsx)(ne,{size:20})]},`client-${t.id}`)})})]})}function eC(', ',(0,W.jsx)(ne,{size:20})]},`client-${t.id}`)})}),$cdSeen.length?(0,W.jsxs)(W.Fragment,{children:[(0,W.jsx)(`h2`,{children:`No orders here yet`}),(0,W.jsx)(`div`,{className:`client-directory ui-items`,children:$cdSeen.map(e=>(0,W.jsxs)(`button`,{className:`ui-item client-directory-card`,type:`button`,onClick:()=>a(e.id),children:[(0,W.jsx)(`span`,{className:`ui-avatar`,"aria-hidden":`true`,children:e.customer.split(/\\s+/).map(e=>e[0]).join(``).slice(0,2).toUpperCase()}),(0,W.jsxs)(`span`,{children:[(0,W.jsx)(`strong`,{children:e.customer}),(0,W.jsxs)(`small`,{children:[e.phone,e.email?`, ${e.email}`:``]}),(0,W.jsx)(`small`,{children:e.address})]}),(0,W.jsx)(ne,{size:20})]},e.id))})]}):null]})}function eC(')
put('(0,W.jsx)(`h2`,{children:`Orders`}),(0,W.jsx)(`div`,{className:`ui-items client-jobs-list`,', '(0,W.jsx)(`h2`,{children:`Orders`}),c.length?null:(0,W.jsx)(`p`,{className:`ui-none`,children:`No orders yet`}),(0,W.jsx)(`div`,{className:`ui-items client-jobs-list`,')
writeFileSync(process.argv[3], out)
console.log('ok', live.length, out.length)
