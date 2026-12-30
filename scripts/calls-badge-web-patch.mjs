// The number on Calls: only calls that came after the last look (same change as src/App.tsx, src/crmUi.tsx and src/ReceptionistPage.tsx on this
// branch), put into the exact live site bundle of Dec 29, 2026 (main 9f068bb, assets/index-time-off-20261229.js), without a build:
// node scripts/calls-badge-web-patch.mjs <live-index.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'

const live = readFileSync(process.argv[2], 'utf8')
if (!live.includes('$toOne') || live.includes('$cSeen')) throw Error('not the expected live site, or already patched')
let out = live
const put = (anchor, text) => {
  if (out.split(anchor).length !== 2) throw Error(`expected once: ${anchor.slice(0, 80)}`)
  out = out.replace(anchor, () => text)
}
// App
put('[P,L]=(0,_.useState)(0),[te,B]=(0,_.useState)(``),', '[P,L]=(0,_.useState)(0),$cRef=(0,_.useRef)({id:``,run:0,saving:!1}),[te,B]=(0,_.useState)(``),')
put('rn=()=>{T(!1),be(!0)};(0,_.useEffect)(()=>{if(!u||!ut){L(0);return}', [
  'rn=()=>{T(!1),be(!0)},$cSeen=(0,_.useCallback)(e=>{let t=$cRef.current;if(!u||t.saving||t.id===e)return;t.saving=!0,t.run++,',
  'fetch(`${ha}/api/receptionist/calls-seen`,{method:`POST`,headers:{Authorization:`Bearer ${u}`,"Content-Type":`application/json`},body:JSON.stringify({call_id:e})})',
  '.then(async n=>{if(n.ok){let r=await n.json();t.id=e,L(r.new_calls)}}).catch(()=>void 0).finally(()=>{t.saving=!1,t.run++})},[u]);',
  '(0,_.useEffect)(()=>{if(!u||!ut){L(0),$cRef.current.id=``;return}',
].join(''))
put('document.visibilityState!==`hidden`&&fetch(`${ha}/api/receptionist/stats`,', 'if(document.visibilityState===`hidden`)return;let $cRun=$cRef.current.run;fetch(`${ha}/api/receptionist/stats`,')
put('e&&L(Number(e.pending_callbacks)||0)', 'e&&$cRun===$cRef.current.run&&L(Number(e.new_calls)||0)')
put('&&t()});return()=>{e.abort(),window.clearInterval(n),r()}},[u,ut,v])',
  '&&t()});return document.addEventListener(`visibilitychange`,t),()=>{e.abort(),window.clearInterval(n),r(),document.removeEventListener(`visibilitychange`,t)}},[u,ut,v])')
put('P?(0,W.jsx)(`em`,{children:P}):null', 'P?(0,W.jsx)(`em`,{"aria-label":`${P} new`,children:P}):null')
put('callId:S,onDetailClosed:pt,', 'callId:S,onSeen:$cSeen,onDetailClosed:pt,')
// The tabs at the bottom of the phone
put('"aria-label":`${n} waiting for a call`', '"aria-label":`${n} new`')
// ReceptionistPage
put('function up({token:e,callId:t=``,onDetailClosed:n,', 'function up({token:e,callId:t=``,onSeen:$cSeen,onDetailClosed:n,')
put('(0,_.useEffect)(()=>{R.current?.abort()},[a])', [
  '(0,_.useEffect)(()=>{R.current?.abort()},[a]);let $cTouch=(0,_.useRef)(0);',
  '(0,_.useEffect)(()=>{let e=()=>{$cTouch.current=Date.now()},t=[`pointerdown`,`pointermove`,`keydown`,`wheel`,`touchstart`,`focus`];',
  'return e(),t.forEach(t=>window.addEventListener(t,e,{passive:!0})),()=>t.forEach(t=>window.removeEventListener(t,e))},[]),',
  '(0,_.useEffect)(()=>{let e=u.reduce((e,t)=>e&&Date.parse(e.started_at)>=Date.parse(t.started_at)?e:t,null);',
  'e&&document.visibilityState!==`hidden`&&Date.now()-$cTouch.current<3e5&&$cSeen?.(e.id)},[u,$cSeen])',
].join(''))
writeFileSync(process.argv[3], out)
console.log('ok', live.length, out.length)
