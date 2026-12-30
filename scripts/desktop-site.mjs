// Makes the site folder that would be released from the live one: node scripts/desktop-site.mjs <live folder> <new folder> [name]
// If the schedule date that follows the scroll is not live yet, it goes into both, so that the two folders differ only by the computer layout.
import { execFileSync } from 'node:child_process'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [live, made, name = 'desktop-20261230'] = process.argv.slice(2)
const index = join(live, 'index.html'), page = () => readFileSync(index, 'utf8')
const script = () => page().match(/src="\/(assets\/index-[^"]+\.js)"/)[1]
const patch = (file, from, to) => execFileSync(process.execPath, [new URL(file, import.meta.url).pathname, from, to], { stdio: 'inherit' })
if (!readFileSync(join(live, script()), 'utf8').includes('$onView')) {
  const next = 'assets/index-schedule-day-test.js'
  patch('schedule-day-web-patch.mjs', join(live, script()), join(live, next))
  writeFileSync(index, page().replace(script(), next))
}
cpSync(live, made, { recursive: true })
patch('desktop-web-patch.mjs', join(live, script()), join(made, `assets/index-${name}.js`))
writeFileSync(join(made, `assets/${name}.css`), readFileSync(new URL('../src/desktop.css', import.meta.url)))
const style = page().match(/ *<link rel="stylesheet" crossorigin href="\/assets\/index-[^"]+\.css">\n/)[0]
writeFileSync(join(made, 'index.html'), page().replace(script(), `assets/index-${name}.js`).replace(style, `${style}${style.replace(/assets\/index-[^"]+/, `assets/${name}.css`)}`))
