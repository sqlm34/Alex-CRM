// Puts the time off delete question (same change as src/TimeOffDelete.tsx and src/App.tsx on this branch) into the exact live site bundle of
// Dec 29, 2026 (main bb88919, assets/index-chatgpt-20261229.js), without a build: node scripts/time-off-delete-web-patch.mjs <live-index.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'

const live = readFileSync(process.argv[2], 'utf8')
if (!live.includes('$poLoad') || live.includes('$to')) throw Error('not the expected live site, or already patched')
let out = live
const put = (anchor, text, times = 1) => {
  if (out.split(anchor).length !== times + 1) throw Error(`expected ${times}: ${anchor.slice(0, 80)}`)
  out = out.replaceAll(anchor, () => text)
}
const j = '(0,W.jsx)', js = '(0,W.jsxs)'
// TimeOffDelete.tsx and timeOffLabel
put('function Ub({blocks:e,onClose:t,onDelete:n,onSave:r}){', [
  'var $toRed={background:`var(--red)`,borderColor:`var(--red)`,color:`#fff`},$toAlert={color:`var(--red)`},',
  '$toNote=e=>e.startsWith(`workiz:closed:`)?`You closed an order booked for this time. It stays taken until the visit was due to start, then it goes away by itself.`:e.startsWith(`workiz:`)?`This time is taken in Workiz, so it can’t be deleted here. Remove it in Workiz and it will leave the CRM in about 5 minutes.`:``,',
  '$toWhen=e=>`${ft(e.blocked_date,rx())}, ${e.all_day?`all day`:pt(bS(e.service_window||``))}`;',
  'function $toSheet({block:e,onClose:t,onDelete:n}){let[r,i]=(0,_.useState)(!1),[a,o]=(0,_.useState)(``),s=(0,_.useRef)(!0);(0,_.useEffect)(()=>(s.current=!0,()=>{s.current=!1}),[]);',
  'let c=$toNote(e.id),l=()=>{i(!0),o(``),n(e.id).then(()=>{s.current&&t(!0)}).catch(e=>{i(!1),o(e instanceof TypeError?`Check the connection and try again.`:AS(e))})};',
  `return ${js}(vt,{title:c?\`Time off from Workiz\`:\`Delete time off?\`,note:$toWhen(e),onClose:()=>t(!1),footer:c?${j}(\`button\`,{type:\`button\`,className:\`ui-btn\`,onClick:()=>t(!1),children:\`OK\`}):`,
  `${js}(W.Fragment,{children:[${j}(\`button\`,{type:\`button\`,className:\`ui-btn\`,onClick:()=>t(!1),children:\`Keep\`}),`,
  `${j}(\`button\`,{type:\`button\`,className:\`ui-btn go\`,style:$toRed,disabled:r,onClick:l,children:r?\`Deleting...\`:\`Delete\`})]}),`,
  `children:[${j}(\`p\`,{children:c||\`This time will open for booking again.\`}),a?${js}(\`p\`,{role:\`alert\`,style:$toAlert,children:[\`Not deleted. \`,a]}):null]})}`,
  'function Ub({blocks:e,onClose:t,onDelete:n,onSave:r}){',
].join(''))
// App
put('[ye,be]=(0,_.useState)(!1),xe=(0,_.useRef)(null),Ce=', '[ye,be]=(0,_.useState)(!1),[$toOne,$toSet]=(0,_.useState)(null),xe=(0,_.useRef)(null),Ce=')
put('Gt=e=>{to(e,u).then(()=>{de(t=>t.filter(t=>t.id!==e)),Ct({force:!0}).catch(()=>void 0),K({type:`success`,message:`Time off removed`})}).catch(e=>{K({type:`error`,message:`Unable to remove time off`,detail:AS(e)})})},',
  'Gt=e=>to(e,u).then(()=>{de(t=>t.filter(t=>t.id!==e)),K({type:`success`,message:`Time off removed`})}).finally(()=>{Ct({force:!0}).catch(()=>void 0)}),')
put('onOpenTimeOff:rn,', '$toDelete:$toSet,', 2)
put('ye?(0,W.jsx)(Ub,{blocks:ue,onClose:()=>be(!1),onDelete:Gt,onSave:Wt}):null]})}',
  'ye?(0,W.jsx)(Ub,{blocks:ue,onClose:()=>be(!1),onDelete:$toSet,onSave:Wt}):null,$toOne?(0,W.jsx)($toSheet,{block:$toOne,onDelete:Gt,onClose:e=>{$toSet(null),e&&be(!1)}},$toOne.id):null]})}')
// The window for a new time off, the schedule
put('"aria-label":`Delete time off`,onClick:()=>n(e.id)', '"aria-label":`Delete time off`,onClick:()=>n(e)')
put('function Wb({groups:e,blocks:t=[],onOpenTimeOff:n,', 'function Wb({groups:e,blocks:t=[],$toDelete:n,')
put('className:`schedule-time-off`,onClick:n,', 'className:`schedule-time-off`,onClick:()=>n?.(t),')
writeFileSync(process.argv[3], out)
console.log('ok', live.length, out.length)
