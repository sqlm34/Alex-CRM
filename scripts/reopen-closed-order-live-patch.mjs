// Lets the owner open a closed order again at its own time (docs/workiz-sync.md, "Closed orders").
// Small one-line replacements for the live Worker bundle, short enough for Find and Replace in Cloudflare's editor.
// Usage from repo root: node scripts/reopen-closed-order-live-patch.mjs <live-worker.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const oneLine = `function closedOrderBlocks(jobs, orders, links, now) { const owners = new Map(orders.filter(order => order.status === 'complete' && links.get(order.id)?.workiz_id).map(order => [links.get(order.id).workiz_id, order.id])); const time = workizTime(now.toISOString()); const others = []; const held = new Map(); for (const job of jobs) { const owner = owners.get(job.id); if (!owner) { others.push(job); continue } const busy = busyTime(job); if (!busy || busy.date < time.date || (busy.date === time.date && busy.start <= time.minutes)) continue; for (const block of workizBlocks([job], orders)) { const key = \`\${block.date}|\${block.window}\`; held.set(key, { ...block, owners: [...(held.get(key)?.owners ?? []), owner] }) } } return { others, blocks: [...held.values()] } }`
const wanted = "const wanted = JSON.stringify(blocks.map(block => ({ id: `${blockPrefix}${block.date}:${block.window}`, ...block })))"
const splits = '/** Splits one Workiz time off into days; declined requests hold no time. */'
const saved = 'async function saveBlocks(sql     , blocks                                    ) {'
export const edits = [
  ["const blockPrefix = 'workiz:'", "const blockPrefix = 'workiz:'; const closedPrefix = 'workiz:closed:'"],
  [splits, `${oneLine} ${splits}`],
  ['const blocks = workizBlocks(jobs, orders, plan.foreign)', 'const { others, blocks: closedBlocks } = closedOrderBlocks(jobs, orders, links, now()); const blocks = workizBlocks(others, orders, plan.foreign)'],
  ['summary.blocks = blocks.length', 'summary.blocks = blocks.length + closedBlocks.length'],
  ['await saveBlocks(sql, blocks)', 'await saveBlocks(sql, blocks, closedBlocks)'],
  [saved, saved.replace(') {', ', closed) {')],
  [wanted, "const taken = new Set(blocks.map(block => `${block.date}|${block.window}`)); const wanted = JSON.stringify([...blocks.map(block => ({ id: `${blockPrefix}${block.date}:${block.window}`, ...block })), ...closed.filter(block => !taken.has(`${block.date}|${block.window}`)).map(({ date, window, owners }) => ({ id: `${closedPrefix}${date}:${window}|${[...owners].sort().join('|')}|`, date, window }))])"],
  // getBookedBookingWindows: two lines in the bundle, the second one is the list of values.
  ['where blocked_date = $1`,\n    [date6]', "where blocked_date = $1 and not ($2 <> '' and id like 'workiz:closed:%' and position('|' || $2 || '|' in id) > 0)`,\n    [date6, excludeJobId]"],
]
export function applyPatch(live) {
  if (live.includes('closedOrderBlocks')) throw Error('already in the live bundle')
  let out = live
  for (const [before, after] of edits) {
    if (out.split(before).length !== 2) throw Error(`not found exactly once in the live bundle: ${before.slice(0, 60)}`)
    out = out.replace(before, () => after)
  }
  let back = out
  for (const [before, after] of [...edits].reverse()) back = back.replace(after, () => before)
  if (back !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(process.argv[3], applyPatch(readFileSync(process.argv[2], 'utf8')))
