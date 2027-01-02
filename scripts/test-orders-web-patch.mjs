// Canceled test orders are known by the company's own number (shared/testOrders.ts) and no longer by a list of 14 ids, and the Statistics page says that they are not counted.
// node scripts/test-orders-web-patch.mjs <copy of main> [date]. Adds one new script and changes index.html only. Undo: revert index.html.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ownPhone } from '../shared/testOrders.ts'

const [site, date = '20270102'] = process.argv.slice(2), index = join(site, 'index.html'), page = readFileSync(index, 'utf8')
const [js] = page.match(/assets\/index-[^"]+\.js/), next = `assets/index-test-orders-${date}.js`
const live = readFileSync(join(site, js), 'utf8')
if (page.split(js).length !== 2) throw Error('index.html names the script twice')
const list = live.match(/var \$hidIds=new Set\(\[[^\]]+\]\);function \$hidIs\(e\)\{return e\.status===`canceled`&&\$hidIds\.has\(e\.id\)\}/)?.[0]
if (!list || live.split('$hidIds').length !== 3) throw Error('not the expected live site, or already patched')
let out = live
for (const [anchor, text] of [
  [list, `function $hidIs(e){return e.status===\`canceled\`&&String(e.phone||\`\`).replace(/\\D/g,\`\`).slice(-10)===\`${ownPhone}\`}`],
  ['Canceled orders are not counted.`', "Canceled orders are not counted, and neither are test orders, the ones with the company's own number as the client's phone.`"],
  ['An order stays in its month even if the visit or the part comes later.`', "An order stays in its month even if the visit or the part comes later. Test orders, the ones with the company's own number as the client's phone, are not counted.`"],
]) {
  const found = out.split(anchor).length - 1
  if (found !== 1 && !(found === 2 && anchor.startsWith('Canceled'))) throw Error(`expected once, found ${found}: ${anchor.slice(0, 90)}`)
  out = found === 2 ? out.replace('Indianapolis time. ' + anchor, () => 'Indianapolis time. ' + text) : out.replace(anchor, () => text)
}
writeFileSync(join(site, next), out)
writeFileSync(index, page.replace(js, next))
console.log('ok', js, '->', next, live.length, out.length)
