// The marked date in the schedule follows the scroll (same change as src/App.tsx on this branch), put into the exact live site bundle, without
// a build. First made for the bundles of Dec 30, 2026 (index-claude-20261230.js and index-hide-tests-20261230.js):
// node scripts/schedule-day-web-patch.mjs <live-index.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'

const live = readFileSync(process.argv[2], 'utf8')
if (live.includes('$onView')) throw Error('already patched')
let out = live
for (const [anchor, text] of [
  // App
  ['[j,M]=(0,_.useState)({day:``,request:0}),', '[j,M]=(0,_.useState)({day:``,request:0}),[$view,$setView]=(0,_.useState)(``),'],
  ['(0,W.jsx)(bt,{day:an,today:Xe,visits:on,closed:sn,onChoose:e=>M(t=>({day:e,request:t.request+1}))})',
    '(0,W.jsx)(bt,{day:$view||an,today:Xe,visits:on,closed:sn,onChoose:e=>{$setView(e),M(t=>({day:e,request:t.request+1}))}})'],
  ['focusDate:an,focusRequest:j.request,', 'focusDate:an,focusRequest:j.request,$onView:$setView,'],
  // ScheduleTimeline
  ['focusDate:u=l,focusRequest:d=0,', 'focusDate:u=l,focusRequest:d=0,$onView,'],
  ['x=(0,_.useRef)(null),S=(0,_.useRef)(``),C=ux(ux(e,l),u),', 'x=(0,_.useRef)(null),S=(0,_.useRef)(``),$go=(0,_.useRef)(``),C=ux(ux(e,l),u),'],
  ['if(t.scrollIntoView({block:`start`,behavior:n?`instant`:`smooth`}),!n)return;', 'if(n||($go.current=u),t.scrollIntoView({block:`start`,behavior:n?`instant`:`smooth`}),!n)return;'],
  ['()=>{o=!0}},[r,i,s,l,u,d,f]),!w.length)', [
    '()=>{o=!0}},[r,i,s,l,u,d,f]),(0,_.useEffect)(()=>{if(!$onView||r||i||s)return;let e=0,t=0,n=()=>{e=0;let t=x.current?.querySelectorAll(`[data-day]`);if(!t?.length)return;',
    'let n=parseFloat(getComputedStyle(t[0]).scrollMarginTop)+24,r=t[0].dataset.day||``;for(let e of t){if(e.getBoundingClientRect().top>n)break;r=e.dataset.day||r}',
    '$go.current&&$go.current!==r||($go.current=``,$onView(r))},a=()=>{$go.current=``},o=e=>{window.clearTimeout(t),t=window.setTimeout(()=>{a(),n()},e)},',
    'c=()=>{$go.current&&o(250),e||=requestAnimationFrame(n)};n(),$go.current&&o(600);',
    'window.addEventListener(`scroll`,c,{passive:!0}),window.addEventListener(`resize`,c),window.addEventListener(`wheel`,a,{passive:!0}),window.addEventListener(`touchmove`,a,{passive:!0});',
    'return()=>{cancelAnimationFrame(e),window.clearTimeout(t),window.removeEventListener(`scroll`,c),window.removeEventListener(`resize`,c),window.removeEventListener(`wheel`,a),window.removeEventListener(`touchmove`,a)}',
    '},[$onView,r,i,s,e,t,u,d]),!w.length)',
  ].join('')],
]) {
  if (out.split(anchor).length !== 2) throw Error(`expected once: ${anchor.slice(0, 80)}`)
  out = out.replace(anchor, () => text)
}
writeFileSync(process.argv[3], out)
console.log('ok', live.length, out.length)
