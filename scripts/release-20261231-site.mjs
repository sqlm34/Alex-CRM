// The site part of the release of Dec 31, 2026, on a copy of the live site: the invoice style, the right Due On day in the Invoice window, and Paid, Part paid, Refund on the lines.
// node scripts/release-20261231-site.mjs <copy of main>. Adds new files and changes index.html only; no live file is overwritten. Undo: revert index.html.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const site = process.argv[2], index = join(site, 'index.html'), here = name => fileURLToPath(new URL(name, import.meta.url))
const page = readFileSync(index, 'utf8'), [js] = page.match(/assets\/index-[^"]+\.js/), [css] = page.match(/assets\/index-[^"]+\.css/)
const next = 'assets/index-line-payments-20261231'
execFileSync(process.execPath, [here('line-payments-web-patch.mjs'), join(site, js), join(site, css), join(site, `${next}.js`), join(site, `${next}.css`)], { stdio: 'inherit' })
// A visit's day has no time. Read as midnight in Greenwich it was the day before in Indianapolis; read as noon here it is the right day.
const code = readFileSync(join(site, `${next}.js`), 'utf8'), from = 'children:`Due On`}),(0,W.jsx)(`dd`,{children:fS(e.date)})'
if (code.split(from).length !== 2) throw Error('Due On not found exactly once')
writeFileSync(join(site, `${next}.js`), code.replace(from, () => from.replace('fS(e.date)', 'fS(`${String(e.date).slice(0,10)}T12:00:00`)')))
if (page.split(js).length !== 2 || page.split(css).length !== 2) throw Error('index.html names a file twice')
writeFileSync(index, page.replace(js, `${next}.js`).replace(css, `${next}.css`))
execFileSync(process.execPath, [here('invoice-site.mjs'), site, 'invoice-20261231'], { stdio: 'inherit' })
