// The order source "Claude" in the CRM (same change as src/App.tsx, src/bookingSource.ts and src/StatisticsPage.tsx on this branch), put into the
// exact live site bundle of Dec 29, 2026 (main 9621ea8, assets/index-calls-badge-20261229.js), without a build:
// node scripts/claude-web-patch.mjs <live-index.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'

const live = readFileSync(process.argv[2], 'utf8')
if (!live.includes('$cSeen') || live.includes('claude_assistant')) throw Error('not the expected live site, or already patched')
let out = live
for (const [anchor, text] of [
  ['e.bookingSourceDetail===`mcp_assistant`?`ChatGPT`:', 'e.bookingSourceDetail===`mcp_assistant`?`ChatGPT`:e.bookingSourceDetail===`claude_assistant`?`Claude`:'],
  ['||e.bookingSourceDetail===`mcp_assistant`?e.', '||e.bookingSourceDetail===`mcp_assistant`||e.bookingSourceDetail===`claude_assistant`?e.'],
  ['||e.booking_source_detail===`mcp_assistant`?e.', '||e.booking_source_detail===`mcp_assistant`||e.booking_source_detail===`claude_assistant`?e.'],
  ['`Website voice`,`ChatGPT`,`Phone Emily`', '`Website voice`,`ChatGPT`,`Claude`,`Phone Emily`'],
]) {
  if (out.split(anchor).length !== 2) throw Error(`expected once: ${anchor}`)
  out = out.replace(anchor, () => text)
}
writeFileSync(process.argv[3], out)
console.log('ok', live.length, out.length)
