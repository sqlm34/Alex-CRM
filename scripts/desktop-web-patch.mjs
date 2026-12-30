// The computer layout (same change as src/App.tsx, src/crmUi.tsx, src/ReceptionistPage.tsx and src/desktop.css on this branch), put into the
// exact live site files without a build. First made for the bundles of Dec 30, 2026 with the schedule date that follows the scroll
// (scripts/schedule-day-web-patch.mjs) already in: node scripts/desktop-web-patch.mjs <live-index.js> <output.js>
// The styles go beside it as their own file: src/desktop.css, linked in index.html after the main style file.
import { readFileSync, writeFileSync } from 'node:fs'

let out = readFileSync(process.argv[2], 'utf8')
const before = out.length
if (out.includes('$open=')) throw Error('already patched')
if (!out.includes('$onView')) throw Error('the schedule date that follows the scroll has to be in first')
const once = text => { if (out.split(text).length !== 2) throw Error(`expected once, found ${out.split(text).length - 1}: ${text.slice(0, 90)}`); return out.indexOf(text) }
const put = (anchor, text) => { once(anchor); out = out.replace(anchor, () => text) }
/** The end of the brackets that open at `at`, minding template strings. */
function close(at) {
  let depth = 0
  const strings = []
  for (let i = at; i < out.length; i++) {
    const c = out[i]
    if (strings.at(-1) === '`') {
      if (c === '\\') i++
      else if (c === '`') strings.pop()
      else if (c === '$' && out[i + 1] === '{') { strings.push(depth); depth++; i++ }
      continue
    }
    if (c === '`') strings.push('`')
    else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) {
      depth--
      if (strings.length && strings.at(-1) === depth) strings.pop()
      else if (!depth) return i + 1
    }
  }
  throw Error('no closing bracket')
}
/** Takes the element that starts with `start` out of the page and leaves `left` in its place. */
function take(start, left) {
  const at = once(start), body = out.indexOf(')(', at) + 1, end = close(body), text = out.slice(at, end)
  out = out.slice(0, at) + left + out.slice(end)
  return text
}

// The menu that folds into icons
put('function Eb(){', [
  'function $Side(){let[e,t]=(0,_.useState)(()=>{try{return localStorage.getItem(`alex-crm-side`)===`small`}catch{return!1}});',
  '(0,_.useLayoutEffect)(()=>{document.documentElement.classList.toggle(`side-small`,e)},[e]);let n=e?`Expand menu`:`Collapse menu`;',
  'return(0,W.jsx)(`button`,{type:`button`,className:`side-toggle`,"aria-label":n,title:n,"aria-expanded":!e,onClick:()=>{t(!e);try{localStorage.setItem(`alex-crm-side`,e?`full`:`small`)}catch{}},',
  'children:(0,W.jsxs)(`svg`,{width:`20`,height:`20`,viewBox:`0 0 24 24`,fill:`none`,stroke:`currentColor`,strokeWidth:`2`,strokeLinecap:`round`,strokeLinejoin:`round`,"aria-hidden":`true`,',
  'children:[(0,W.jsx)(`path`,{d:`M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18`}),(0,W.jsx)(`path`,{d:e?`m14 9 3 3-3 3`:`m16 15-3-3 3-3`})]})})}function Eb(){',
].join(''))
put('(0,W.jsx)(`button`,{className:`menu-close ui-icon`,', '(0,W.jsx)($Side,{}),(0,W.jsx)(`button`,{className:`menu-close ui-icon`,')
put('v===`dashboard`||v===`job`&&N?`page`', 'v===`dashboard`||v===`job`&&N&&N!==`clients`?`page`')
put('"aria-current":v===`clients`||v===`clientEdit`?`page`', '"aria-current":v===`clients`||v===`clientEdit`||v===`job`&&N===`clients`?`page`')

// The old side list goes; the lists of the page become the lists beside the open order
const oldSide = take('(0,W.jsxs)(`aside`,{className:`job-side-list`,', '$ASIDE')
if (!oldSide.includes('embedded:!0')) throw Error('unexpected side list')
put('D&&v===`job`&&N?$ASIDE:null', [
  '$open?(0,W.jsx)(`aside`,{className:`job-side-list`,"aria-label":$open===`schedule`?`Upcoming visits`:$open===`dashboard`?`Order history`:`Clients`,',
  'children:$open===`clients`?$people():(0,W.jsxs)(W.Fragment,{children:[$bar($open),$open===`schedule`?$visits():$history()]})},$open):null',
].join(''))
put('className:`workspace page-${v}${v===`job`?` job-workspace${D&&N?` with-side-list`:``}`:``}`', 'className:`workspace page-${v}${v===`job`?` job-workspace`:``}${$open?` with-side-list beside-${$open}`:``}`')
const inList = '$open&&(v===`schedule`||v===`dashboard`||v===`clients`)?null:'
let bar = take('(0,W.jsxs)(`header`,{className:`topbar schedule-topbar`,', '$bar(v)')
put('v===`schedule`||v===`dashboard`?$bar(v):', `${inList}v===\`schedule\`||v===\`dashboard\`?$bar(v):`)
for (const page of ['schedule', 'dashboard']) {
  const was = `"aria-pressed":v===\`${page}\`,onClick:()=>vt(\`${page}\`)`
  if (bar.split(was).length !== 2) throw Error('unexpected Upcoming and History buttons')
  bar = bar.replace(was, () => `"aria-pressed":$at===\`${page}\`,onClick:()=>$show(\`${page}\`)`)
}
if (bar.split('v===`schedule`&&!cn?').length !== 2) throw Error('unexpected week')
bar = bar.replace('v===`schedule`&&!cn?', () => '$at===`schedule`&&!cn?')
const chosen = 'selectedId:$open&&v===`job`?h:void 0,'
const history = take('(0,W.jsx)(Yb,{jobs:nt,', '$history()').replace('{jobs:nt,', () => `{jobs:nt,${chosen}`)
const visits = take('(0,W.jsx)(Wb,{groups:it,', '$visits()').replace('{groups:it,', () => `{groups:it,${chosen}`)
let people = take('(0,W.jsx)($S,{jobs:$hidJobs,', '$people()')
put('v===`dashboard`?$history():v===`schedule`?$visits():', `${inList}v===\`dashboard\`?$history():v===\`schedule\`?$visits():`)
for (const [was, now] of [
  ['{jobs:$hidJobs,', '{jobs:$hidJobs,$openId:$open?h:void 0,$first:$open===`clients`&&v===`clients`,'],
  ['onResumeDraft:e=>{', 'onResumeDraft:e=>{if($open&&!gt())return;ee(`schedule`);'],
  ['onEditClient:Yt', 'onEditClient:e=>{(!$open||gt())&&Yt(e)}'],
]) {
  if (people.split(was).length !== 2) throw Error(`unexpected clients list: ${was}`)
  people = people.replace(was, () => now)
}
put('cn=!!te.trim();return ct?', [
  'cn=!!te.trim(),$open=D?v===`schedule`||v===`dashboard`||v===`clients`?v:v===`job`||v===`new`||v===`clientEdit`&&N===`clients`?N:``:``,',
  '$show=e=>{if(!$open||v!==`job`&&v!==`new`){vt(e);return}ee(e),Pe.current=e};',
  '(0,_.useEffect)(()=>{if(ct||ma&&!c||!$open||v!==`schedule`&&v!==`dashboard`)return;let e=v===`schedule`?Gb(it,Xe)||it[0]?.jobs[0]:nt[0];e&&en(e.id)});',
  `let $bar=$at=>${bar},$history=()=>${history},$visits=()=>${visits},$people=()=>${people};return ct?`,
].join(''))
put('r.observe(e),()=>r.disconnect()},[v]);let an=', 'r.observe(e),()=>r.disconnect()},[v,D,N]);let an=')
put('(0,W.jsx)(eC,{jobs:$hidJobs,orderNumbers:$e,client:$cdOne??at,$poToken:ut?u:void 0,onFieldChange:Ht,onOpenJob:en,onSave:Kt,onNewJob:e=>{nn(),Zt(e)}})',
  '(0,W.jsx)(eC,{jobs:$hidJobs,orderNumbers:$e,client:$cdOne??at,$poToken:ut?u:void 0,onFieldChange:Ht,onOpenJob:en,onSave:Kt,onNewJob:e=>{nn(),Zt(e)}},$open?h:void 0)')
// Which list stays beside what is opened, also after an order is deleted
put('let n=Ke.current===`job`?Pe.current:Ke.current', 'let n=Ke.current===`job`?$open||Pe.current:Ke.current')
put('ee(Ke.current===`schedule`||Ke.current===`dashboard`?Ke.current:``)', 'ee(Ke.current===`schedule`||Ke.current===`dashboard`?Ke.current:D&&(Ke.current===`new`||Ke.current===`clientEdit`)?N:``)')
put('Be.current=dt(`schedule`),y(`new`)', 'Be.current=dt(`schedule`),ee(`schedule`),y(`new`)')
put('Yt=e=>{Fe.current=dt(`clients`),g(e)', 'Yt=e=>{Fe.current=dt(`clients`),D&&ee(`clients`),g(e)')

// The date follows the scroll of the list's own column too
put('window.addEventListener(`scroll`,c,{passive:!0}),window.addEventListener(`resize`,c),window.addEventListener(`wheel`,a', 'window.addEventListener(`scroll`,c,{passive:!0,capture:!0}),window.addEventListener(`resize`,c),window.addEventListener(`wheel`,a')
put('window.removeEventListener(`scroll`,c),window.removeEventListener(`resize`,c),window.removeEventListener(`wheel`,a)', 'window.removeEventListener(`scroll`,c,{capture:!0}),window.removeEventListener(`resize`,c),window.removeEventListener(`wheel`,a)')

// Clients: one is always open beside the list, and its row is marked
put('function $S({jobs:e,directory:$cdRows,', 'function $S({jobs:e,$openId,$first,directory:$cdRows,')
put('for(let t of e)m.set(yp(t),(m.get(yp(t))||0)+1);return(0,W.jsxs)(`section`,{className:`clients-page`,', [
  'for(let t of e)m.set(yp(t),(m.get(yp(t))||0)+1);let $job=e.find(e=>e.id===$openId),$card=$job?p.get(yp($job))?.id:$openId,$one=$first?$card||p.values().next().value?.id||$cdSeen[0]?.id:void 0,$box=(0,_.useRef)(null);',
  '(0,_.useEffect)(()=>{$one&&a($one)},[$one]),(0,_.useEffect)(()=>{$card&&$box.current?.querySelector(`[aria-current=true]`)?.scrollIntoView({block:`nearest`})},[$card]);',
  'return(0,W.jsxs)(`section`,{className:`clients-page`,ref:$box,',
].join(''))
put('{className:`ui-item client-profile-card`,type:`button`,onClick:()=>a(t.id),', '{className:`ui-item client-profile-card`,"aria-current":t.id===$card||void 0,type:`button`,onClick:()=>a(t.id),')
put('{className:`ui-item client-directory-card`,type:`button`,onClick:()=>a(e.id),', '{className:`ui-item client-directory-card`,"aria-current":e.id===$card||void 0,type:`button`,onClick:()=>a(e.id),')

// Calls: the open call stands beside the list
put('Se=U?.id;(0,_.useEffect)(()=>{if(!Se)return;let e=_e.current,t=document.body.style.overflow;', 'Se=U?.id,$split=ht(`(min-width: 1120px)`);(0,_.useEffect)(()=>{if(!Se)return;let e=_e.current;if($split)return e?.show(),()=>e?.close();let t=document.body.style.overflow;')
put('n?.(),e?.close(),document.body.style.overflow=t}},[Se,n]);', 'n?.(),e?.close(),document.body.style.overflow=t}},[Se,n,$split]);')
put('Be=op.find(e=>e.tab===a);return(0,W.jsxs)(`section`,{className:`receptionist-page`,', [
  'Be=op.find(e=>e.tab===a),$call=$split&&Pe&&!re&&!me&&!U?Fe[0]?.calls[0]:void 0;(0,_.useEffect)(()=>{$call&&je($call)},[$call]);',
  'return(0,W.jsxs)(`section`,{className:`receptionist-page${$split&&Pe?` with-detail`:``}`,',
].join(''))
put('{type:`button`,className:`ui-item receptionist-call-card`,onClick:', '{type:`button`,className:`ui-item receptionist-call-card`,"aria-current":$split&&e.id===Se||void 0,onClick:')
const backToCalls = take('(0,W.jsx)(`button`,{type:`button`,className:`ui-icon`,autoFocus:!0,disabled:me,"data-receptionist-detail-back":!0,', '$BACK')
put('$BACK', `$split?null:${backToCalls}`)

writeFileSync(process.argv[3], out)
console.log('ok', before, out.length)
