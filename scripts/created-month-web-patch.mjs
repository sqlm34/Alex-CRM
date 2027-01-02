// The words on the Statistics page for orders counted by the day they were created (src/StatisticsPage.tsx on this branch), put into the exact live site files without a build.
// node scripts/created-month-web-patch.mjs <copy of main> [date]. Adds one new script and changes index.html only; no live file is overwritten. Undo: revert index.html.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [site, date = '20270102'] = process.argv.slice(2), index = join(site, 'index.html'), page = readFileSync(index, 'utf8')
const [js] = page.match(/assets\/index-[^"]+\.js/), next = `assets/index-created-month-${date}.js`
const live = readFileSync(join(site, js), 'utf8')
if (live.includes('$cmDays') || page.split(js).length !== 2) throw Error('already patched, or index.html names the script twice')
const how = text => '(0,W.jsxs)(`details`,{children:[(0,W.jsx)(`summary`,{children:`How it is counted`}),(0,W.jsx)(`p`,{className:`statistics-basis`,children:`' + text + '`})]})'
let out = live
for (const [anchor, text, times = 1] of [
  ['function Tu({series:e,max:t,label:n,month:r}){', 'var $cmDay=e=>new Date(`${e}T12:00:00`).toLocaleDateString(`en-US`,{month:`short`,day:`numeric`}),$cmDays=e=>e.created_on?`Created ${$cmDay(e.created_on)}, visit ${$cmDay(e.service_date)}`:e.service_date;function Tu({series:e,max:t,label:n,month:r}){'],
  ['children:[e.service_date,`, `,e.appliance,', 'children:[$cmDays(e),`, `,e.appliance,', 2],
  ['children:i===null?`Orders per day`:', 'children:i===null?`New orders per day`:'],
  ['children:`No active confirmed parts receipt. Some orders may not require parts.`', 'children:`Orders created this month with no active confirmed parts receipt. Some may not require parts.`'],
  ['F.orders?null:(0,W.jsx)(`p`,{className:`ui-none`,children:`No orders for this month.`})]', 'F.orders?null:(0,W.jsx)(`p`,{className:`ui-none`,children:`No orders for this month.`}),' + how('By the day the order was created, Indianapolis time. Canceled orders are not counted.') + ']'],
  ['(0,W.jsx)(`h2`,{children:`Orders this month`})', '(0,W.jsx)(`h2`,{children:`Orders created this month`})'],
  ['(0,W.jsx)(`p`,{children:`No matching orders for this month.`})]}):(0,W.jsx)(`p`,{role:`status`,children:`Loading orders...`})]})]})', '(0,W.jsx)(`p`,{children:`No matching orders for this month.`})]}):(0,W.jsx)(`p`,{role:`status`,children:`Loading orders...`})]}),' + how('By the day the order was created, Indianapolis time. An order stays in its month even if the visit or the part comes later.') + ']})'],
]) {
  const found = out.split(anchor).length - 1
  if (found !== times) throw Error(`expected ${times}, found ${found}: ${anchor.slice(0, 90)}`)
  out = out.replaceAll(anchor, () => text)
}
writeFileSync(join(site, next), out)
writeFileSync(index, page.replace(js, next))
console.log('ok', js, '->', next, live.length, out.length)
