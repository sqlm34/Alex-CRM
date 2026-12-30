// The owner's 13 canceled test orders left out of the lists (same change as src/App.tsx and src/hiddenOrders.ts on this branch), put into the
// exact live site bundle of Dec 30, 2026 (main 3074964, assets/index-claude-20261230.js), without a build:
// node scripts/hide-test-orders-web-patch.mjs <live-index.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'

const source = readFileSync(new URL('../src/hiddenOrders.ts', import.meta.url), 'utf8')
const ids = [...source.matchAll(/'((?:J-|workiz-gmail-)[^']+)'/g)].map(match => match[1])
if (ids.length !== 13 || new Set(ids).size !== 13) throw Error('expected 13 ids')
const live = readFileSync(process.argv[2], 'utf8')
if (!live.includes('claude_assistant') || live.includes('$hidJobs')) throw Error('not the expected live site, or already patched')
let out = live
for (const [anchor, text] of [
  ['function sx(e){return e.status===`complete`||e.status===`canceled`}',
    `function sx(e){return e.status===\`complete\`||e.status===\`canceled\`}var $hidIds=new Set([${ids.map(id => `\`${id}\``).join()}]);function $hidIs(e){return e.status===\`canceled\`&&$hidIds.has(e.id)}`],
  ['et=(0,_.useMemo)(()=>{let e=te.trim().toLowerCase();return e?f.filter(t=>ax(t,e,$e.get(t.id))):f},[f,$e,te])',
    '$hidJobs=(0,_.useMemo)(()=>f.filter(e=>!$hidIs(e)),[f]),et=(0,_.useMemo)(()=>{let e=te.trim().toLowerCase();return e?$hidJobs.filter(t=>ax(t,e,$e.get(t.id))):$hidJobs},[$hidJobs,$e,te])'],
  ['(0,_.useMemo)(()=>[...f,...$cdFree],[$cdFree,f])', '(0,_.useMemo)(()=>[...$hidJobs,...$cdFree],[$cdFree,$hidJobs])'],
  ['(0,W.jsx)($S,{jobs:f,', '(0,W.jsx)($S,{jobs:$hidJobs,'],
  ['(0,W.jsx)(eC,{jobs:f,', '(0,W.jsx)(eC,{jobs:$hidJobs,'],
]) {
  if (out.split(anchor).length !== 2) throw Error(`expected once: ${anchor.slice(0, 80)}`)
  out = out.replace(anchor, () => text)
}
writeFileSync(process.argv[3], out)
console.log('ok', live.length, out.length)
