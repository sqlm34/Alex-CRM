// Puts the past orders (same change as src/PastOrders.tsx, src/App.tsx, src/api.ts on this branch) into the exact live site bundle of
// Dec 28, 2026 (main e35ef5c, assets/index-clients-20261228.js), without a build: node scripts/past-orders-web-patch.mjs <live-index.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'

const live = readFileSync(process.argv[2], 'utf8')
if (!live.includes('$cdLoad') || live.includes('$po')) throw Error('not the expected live site, or already patched')
let out = live
const put = (anchor, text) => {
  if (out.split(anchor).length !== 2) throw Error(`anchor not unique: ${anchor.slice(0, 80)}`)
  out = out.replace(anchor, () => text)
}
const j = '(0,W.jsx)', js = '(0,W.jsxs)', note = (anchor, text) => put(anchor, text + anchor)
// api.ts and PastOrders.tsx
note('async function $cdLoad(e){', [
  'async function $poLoad(e,t,n){if(!n)return[];let r=await fetch(`${q}/api/past-orders/find`,{method:`POST`,headers:{"Content-Type":`application/json`,..._a(n)},body:JSON.stringify({client:e,phone:t}),cache:`no-store`});if(r.status===404)return[];if(!r.ok)throw await xa(r,`Unable to load past orders`);return r.json()}',
  'var $poUsd=e=>e.toLocaleString(`en-US`,{style:`currency`,currency:`USD`}),$poDay=e=>e?new Date(`${e.slice(0,10)}T12:00:00`).toLocaleDateString(`en-US`,{month:`short`,day:`numeric`,year:`numeric`}):``,',
  '$poClass=e=>/^done/i.test(e)?`complete`:/^cancel/i.test(e)?`canceled`:`scheduled`,$poPaid=e=>{let t=e.replace(/_offline$/,``).replace(/_/g,` `);return t.charAt(0).toUpperCase()+t.slice(1)},$poBlock={display:`block`},$poLines={whiteSpace:`pre-line`};',
  'function $poList({client:e,token:t}){let[n,r]=(0,_.useState)([]);(0,_.useEffect)(()=>{let n=!1;return r([]),$poLoad(e.id,e.phone,t).then(e=>{n||r(e)}).catch(()=>void 0),()=>{n=!0}},[e.id,t]);if(!n.length)return null;',
  `return ${js}(W.Fragment,{children:[${j}(\`h2\`,{children:\`Past orders from Workiz\`}),${j}(\`div\`,{className:\`past-orders\`,children:n.map(e=>${js}(\`details\`,{className:\`ui-disclosure\`,children:[`,
  `${js}(\`summary\`,{children:[${js}(\`span\`,{children:[e.job_type||e.name||\`Appliance repair\`,${js}(\`small\`,{children:[$poDay(e.service_date),\`, Workiz #\`,e.number,e.total?\`, \${$poUsd(e.total)}\`:\`\`]})]}),${j}(\`span\`,{className:\`ui-tag \${$poClass(e.status)}\`,children:e.status})]}),`,
  `${js}(\`div\`,{children:[e.name&&e.job_type?${j}(\`p\`,{children:e.name}):null,e.description?${j}(\`p\`,{style:$poLines,children:e.description}):null,`,
  `${js}(\`p\`,{children:[e.customer,\`, \`,e.address,e.service_window?${js}(W.Fragment,{children:[${j}(\`br\`,{}),e.service_window]}):null]}),`,
  `e.items.length?${j}(\`p\`,{children:e.items.map((e,t)=>${js}(\`span\`,{style:$poBlock,children:[e.name,e.quantity>1?\` x \${e.quantity}\`:\`\`,\`: \`,$poUsd(e.total)]},t))}):null,`,
  `e.total?${js}(\`p\`,{children:[${js}(\`strong\`,{children:[\`Total \`,$poUsd(e.total)]}),e.due>0?\`, not paid \${$poUsd(e.due)}\`:\`\`,e.payments.map((e,t)=>${js}(\`span\`,{style:$poBlock,children:[$poPaid(e.type),\` \`,$poUsd(e.amount),e.date?\`, \${$poDay(e.date)}\`:\`\`,e.pending?\`, pending\`:\`\`]},t))]}):null,`,
  `e.notes.map((e,t)=>${js}(\`p\`,{style:$poLines,children:[${js}(\`small\`,{style:$poBlock,children:[\`Note\`,e.date?\`, \${$poDay(e.date)}\`:\`\`]}),e.text]},t)),`,
  `e.tags.length?${j}(\`p\`,{children:e.tags.map(e=>${j}(\`span\`,{className:\`ui-tag\`,style:{marginRight:6},children:e},e))}):null,`,
  `e.link?${j}(\`p\`,{children:${j}(\`a\`,{href:e.link,target:\`_blank\`,rel:\`noreferrer\`,children:\`Photos and full order in Workiz\`})}):null]})]},e.id))})]})}`,
].join(''))
// App
put('(0,W.jsx)(eC,{jobs:f,orderNumbers:$e,client:$cdOne??at,', '(0,W.jsx)(eC,{jobs:f,orderNumbers:$e,client:$cdOne??at,$poToken:ut?u:void 0,')
put('function eC({jobs:e,orderNumbers:t,client:n,', 'function eC({jobs:e,orderNumbers:t,client:n,$poToken:$poT,')
put('children:fb[e.status]})]},e.id))}),(0,W.jsx)(`h2`,{children:`Contact details`})', 'children:fb[e.status]})]},e.id))}),(0,W.jsx)($poList,{client:n,token:$poT}),(0,W.jsx)(`h2`,{children:`Contact details`})')
put('children:`No orders here yet`', 'children:`Clients from Workiz`')
writeFileSync(process.argv[3], out)
console.log('ok', live.length, out.length)
