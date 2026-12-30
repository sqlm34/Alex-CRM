// Calls opens on All (same change as src/ReceptionistPage.tsx on this branch), put into the exact live site bundle, without a build.
// First made for index-schedule-day-20261230.js:  node scripts/calls-all-web-patch.mjs <live-index.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'

const live = readFileSync(process.argv[2], 'utf8')
let out = live
for (const [anchor, text] of [
  // The first tab
  ['onOpenJob:r,onOpenCustomer:i}){let[a,o]=(0,_.useState)(`Callbacks`),', 'onOpenJob:r,onOpenCustomer:i}){let[a,o]=(0,_.useState)(`Calls`),'],
  // It used to move to All only when nobody was waiting for a call
  ['l.current||(l.current=!0,n.some(e=>ip(e,`Callbacks`))||o(`Calls`)),', ''],
  // Back from Emily settings
  ['onClick:()=>Re(ze?Le?`Callbacks`:`Calls`:`Emily settings`)', 'onClick:()=>Re(ze?`Calls`:`Emily settings`)'],
]) {
  if (out.split(anchor).length !== 2) throw Error(`expected once: ${anchor.slice(0, 80)}`)
  out = out.replace(anchor, () => text)
}
writeFileSync(process.argv[3], out)
console.log('ok', live.length, out.length)
