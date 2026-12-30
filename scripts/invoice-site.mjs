// Adds src/invoice.css to a copy of the live site as a file of its own: node scripts/invoice-site.mjs <site folder> [name]
// The script and the styles that are live are not touched, so other changes can go out before or after this one.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [site, name = 'invoice-20261230'] = process.argv.slice(2)
const index = join(site, 'index.html'), page = readFileSync(index, 'utf8')
if (page.includes('/assets/invoice-')) throw Error('already there')
const links = page.match(/ *<link rel="stylesheet" crossorigin href="\/assets\/[^"]+\.css">\r?\n/g)
if (!links) throw Error('no style in index.html')
const last = links.at(-1)
writeFileSync(join(site, `assets/${name}.css`), readFileSync(new URL('../src/invoice.css', import.meta.url)))
writeFileSync(index, page.replace(last, () => last + last.replace(/assets\/[^"]+/, `assets/${name}.css`)))
console.log('ok, invoice style added')
