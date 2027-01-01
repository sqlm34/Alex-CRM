// The large signature field on phones of several sizes, upright and sideways, in Chromium (Android) and WebKit (iPhone): the page in public/sign,
// the real Worker on an in-memory database and the live CRM files. All people and prices are invented and nothing leaves this computer.
// LIVE_SITE=<copy of branch main> node scripts/signature-field.browser.mjs   Pictures: artifacts/signature-field
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium, webkit } from '@playwright/test'
import { createLab } from './fixtures/approval-lab.mjs'

const live = resolve(process.env.LIVE_SITE || 'artifacts/live-site'), out = resolve('artifacts/signature-field')
mkdirSync(out, { recursive: true })
const port = 5192, origin = `http://127.0.0.1:${port}`, api = 'https://alex-crm-api.alexeasyrepair.workers.dev'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' }
// /sign/ is the page of this branch, /before/ the one on the live site.
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url, origin).pathname), name = path.endsWith('/') ? `${path}index.html` : path
  const file = name.startsWith('/before/') ? join(live, 'sign', name.slice(8)) : name.startsWith('/sign/') ? join('public', name) : join(live, name)
  try { response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(readFileSync(file)) } catch { response.writeHead(404).end() }
}).listen(port, '127.0.0.1')

const lab = await createLab(), problems = []
const engines = process.env.ENGINE ? [process.env.ENGINE] : ['chromium', 'webkit'] // ENGINE=webkit runs one of them
const browsers = Object.fromEntries(await Promise.all(engines.map(async engine => [engine, await { chromium, webkit }[engine].launch()])))
async function openPage(engine, width, height) {
  const phone = Math.min(width, height) < 600
  const context = await browsers[engine].newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US' })
  await context.route(url => url.origin !== origin, async route => {
    const request = route.request()
    if (!request.url().startsWith(`${api}/`)) return route.abort()
    const answer = await lab.handle(new Request(request.url(), { method: request.method(), headers: request.headers(), body: ['GET', 'HEAD', 'OPTIONS'].includes(request.method()) ? undefined : request.postData() }))
    await route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => problems.push(`${engine} ${width}x${height}: ${error.message}`))
  return page
}
// Chromium gets real touches, which would scroll the page if the field let them; WebKit has only the mouse here.
async function stroke(page, engine, points) {
  if (engine === 'chromium' && await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const session = await page.context().newCDPSession(page), send = (type, spots) => session.send('Input.dispatchTouchEvent', { type, touchPoints: spots.map(([x, y]) => ({ x, y })) })
    await send('touchStart', [points[0]])
    for (const point of points.slice(1)) await send('touchMove', [point])
    await send('touchEnd', [])
    return session.detach()
  }
  await page.mouse.move(...points[0]); await page.mouse.down()
  for (const point of points.slice(1)) await page.mouse.move(...point)
  await page.mouse.up()
}
const curve = points => points.flatMap((point, i) => i ? Array.from({ length: 8 }, (_, k) => { const p = points[i - 1], t = (k + 1) / 8, e = t * t * (3 - 2 * t); return [p[0] + (point[0] - p[0]) * t, p[1] + (point[1] - p[1]) * e] }) : [point])
const name = [[[.1, .72], [.17, .22], [.24, .74], [.31, .2], [.35, .6]], [[.38, .62], [.42, .5], [.46, .64], [.5, .5], [.53, .64], [.58, .48], [.62, .64], [.68, .5], [.74, .62], [.9, .46]]].map(curve)
const pad = page => page.locator('.pad').evaluate(node => { const { x, y, width, height } = node.getBoundingClientRect(); return { x, y, width, height } })
const ink = page => page.locator('.pad path').evaluate(node => { const { x, y, width, height } = node.getBoundingClientRect(); return [x, y, x + width, y + height] })
const range = points => [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))]
const near = (found, wanted, limit, text) => found.forEach((value, i) => assert.ok(Math.abs(value - wanted[i]) <= limit, `${text}: ${found} instead of ${wanted}`))
// Scrolled by hand: scrollIntoView of an svg stops short in WebKit, and the touch would land below the screen.
const middle = async page => {
  await page.locator('.pad').evaluate(node => { const { top, height } = node.getBoundingClientRect(); scrollBy(0, top + height / 2 - innerHeight / 2) })
  await page.waitForTimeout(300)
  const area = await pad(page), screen = page.viewportSize().height
  assert.ok(area.y >= 0 && area.y + area.height <= screen, `the whole field is not visible at once: ${area.y} ${area.height} ${screen}`)
}
async function draw(page, engine, label) {
  await middle(page)
  const area = await pad(page), before = await page.evaluate(() => scrollY)
  const lines = name.map(line => line.map(([x, y]) => [area.x + area.width * x, area.y + area.height * y]))
  for (const line of lines) await stroke(page, engine, line)
  assert.equal(await page.evaluate(() => scrollY), before, `${label}: the page scrolled while signing`)
  // The line is 3 wide, a browser may or may not count it in.
  near(await ink(page), range(lines.flat()), 3, `${label}: the line is not under the finger`)
  return area
}

let number = 0
async function request() {
  const id = `F-${++number}`
  await lab.addJob(id, [['Drain pump', 16500], ['Labor', 17500]], { customer: `Nora Whitfield ${number}` })
  const { data } = await lab.api('POST', `jobs/${id}/approval`, { diagnosis: 'The drain pump is worn out and no longer runs, so water stays in the drum.', first: ['item-0'] }, lab.token)
  return data.open.url.split('#')[1]
}

async function walk([engine, width, height]) {
  const label = `${engine}-${width}x${height}`, secret = await request(), page = await openPage(engine, width, height), sideways = width > height && height < 600
  await page.goto(`${origin}/sign/#${secret}`)
  const go = page.getByRole('button', { name: 'Sign and approve' })
  await go.waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: the page scrolls sideways`)
  await go.click()
  await page.getByText('Please sign in the box above.').waitFor()
  const area = await draw(page, engine, label)
  await page.screenshot({ path: join(out, `${label}.png`) })
  assert.ok(area.height <= height - 80, `${label}: no room left to scroll`)
  assert.ok(sideways ? area.width >= width - 80 : area.width >= Math.min(width, 560) - 62, `${label}: narrow`)
  assert.ok(area.height >= (sideways ? 150 : 260), `${label}: low`)
  const size = `${Math.round(area.width)}x${Math.round(area.height)}`
  await page.getByRole('button', { name: 'Clear' }).click()
  await go.click()
  await page.getByText('Please sign in the box above.').waitFor()
  await draw(page, engine, label)
  if (Math.min(width, height) < 600) {
    // Turned and turned back: the drawing stays whole and keeps its shape, the next line lands under the finger, and nothing shrinks.
    const first = await ink(page)
    await page.setViewportSize({ width: height, height: width })
    await middle(page)
    const turned = await pad(page), moved = await ink(page)
    assert.ok(moved[0] >= turned.x - 1 && moved[1] >= turned.y - 1 && moved[2] <= turned.x + turned.width + 1 && moved[3] <= turned.y + turned.height + 1, `${label}: cut after turning`)
    near([(moved[2] - moved[0]) / (moved[3] - moved[1])], [(first[2] - first[0]) / (first[3] - first[1])], .1, `${label}: squeezed after turning`)
    const line = [[.05, .9], [.95, .85]].map(([x, y]) => [turned.x + turned.width * x, turned.y + turned.height * y])
    await stroke(page, engine, [line[0], [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2], line[1]])
    const both = await ink(page)
    near(both, [Math.min(moved[0], line[0][0]), moved[1], Math.max(moved[2], line[1][0]), Math.max(moved[3], line[0][1])], 3, `${label}: the line after turning`)
    await page.screenshot({ path: join(out, `${label}-turned.png`) })
    await page.setViewportSize({ width, height })
    await middle(page)
    await page.getByRole('button', { name: 'Clear' }).click()
    await draw(page, engine, label)
  }
  const drawn = await ink(page)
  await go.click()
  await page.getByRole('heading', { name: 'Signed, thank you' }).waitFor()
  await page.locator('.signature').evaluate(node => node.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: join(out, `${label}-signed.png`) })
  const saved = (await lab.api('GET', `public/approval/${secret}`)).data.approval.strokes, [left, top, right, bottom] = range(saved.flat())
  assert.equal(saved.length, 2)
  assert.ok(left >= 0 && top >= 0 && right <= 1000 && bottom <= 360, `${label}: ${[left, top, right, bottom]}`)
  near([(right - left) / (bottom - top)], [(drawn[2] - drawn[0]) / (drawn[3] - drawn[1])], .12, `${label}: saved with another shape`)
  await page.context().close()
  return `${label}: field ${size}, saved ${right - left}x${bottom - top}`
}

// The red hint: only after a press without a signature, gone with the first touch of the field, and a signed field is always accepted.
async function hints(engine, width, height) {
  const label = `hints ${engine}-${width}x${height}`, hint = 'Please sign in the box above.'
  const start = async () => {
    const page = await openPage(engine, width, height)
    await page.goto(`${origin}/sign/#${await request()}`)
    const go = page.getByRole('button', { name: 'Sign and approve' }), shown = () => page.getByText(hint).isVisible()
    await go.waitFor()
    return { page, go, shown, clear: () => page.getByRole('button', { name: 'Clear' }).click(), accepted: async () => { await go.click(); await page.getByRole('heading', { name: 'Signed, thank you' }).waitFor(); await page.context().close() } }
  }
  const first = await start()
  await draw(first.page, engine, label)
  assert.equal(await first.shown(), false, `${label}: a hint without a press`)
  await first.page.screenshot({ path: join(out, `signed-field-${engine}.png`) })
  await first.accepted()

  const empty = await start()
  await empty.go.click()
  assert.equal(await empty.shown(), true, `${label}: no hint on an empty field`)
  // At the very bottom of the page, where a shorter page would move the field under the finger.
  await empty.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await empty.page.waitForTimeout(300)
  const area = await pad(empty.page), at = (x, y) => [area.x + area.width * x, area.y + area.height * y], line = [at(.1, .8), at(.4, .6), at(.9, .8)]
  await stroke(empty.page, engine, line)
  assert.deepEqual(await pad(empty.page), area, `${label}: the field moved`)
  near(await ink(empty.page), range(line), 3, `${label}: the line after the hint`)
  assert.equal(await empty.shown(), false, `${label}: the hint stays after signing`)
  await empty.accepted()

  const again = await start()
  await draw(again.page, engine, label)
  await again.clear()
  await again.go.click()
  assert.equal(await again.shown(), true, `${label}: a cleared field was accepted`)
  await draw(again.page, engine, label)
  assert.equal(await again.shown(), false, `${label}: the hint stays after Clear and signing`)
  await again.accepted()

  const turned = await start()
  await draw(turned.page, engine, label)
  await turned.page.setViewportSize({ width: height, height: width })
  await turned.page.waitForTimeout(300)
  assert.equal(await turned.shown(), false)
  await turned.accepted()

  // The hint about the name goes away by typing, not by drawing.
  const named = await start(), field = named.page.getByLabel('Your full name'), ask = named.page.getByText('Please type your full name.')
  await field.fill('')
  await named.go.click()
  await draw(named.page, engine, label)
  assert.equal(await ask.isVisible(), true)
  await field.pressSequentially('Nora')
  assert.equal(await ask.isVisible(), false)
  await named.accepted()
  return `${label}: all five ways accepted`
}

// Someone scribbles without end: the server still takes it.
async function longest() {
  const secret = await request(), page = await openPage('chromium', 430, 740)
  await page.goto(`${origin}/sign/#${secret}`)
  await page.getByRole('button', { name: 'Sign and approve' }).waitFor()
  await page.locator('.pad').evaluate(node => {
    node.setPointerCapture = () => undefined
    const area = node.getBoundingClientRect(), send = (type, x, y) => node.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: area.left + x, clientY: area.top + y, bubbles: true }))
    send('pointerdown', 0, 0)
    for (let i = 0; i < 5000; i++) send('pointermove', i % 2 ? area.width * 2 : -50, i % area.height)
    send('pointerup', 0, 0)
  })
  await page.getByRole('button', { name: 'Sign and approve' }).click()
  await page.getByRole('heading', { name: 'Signed, thank you' }).waitFor()
  const { strokes } = (await lab.api('GET', `public/approval/${secret}`)).data.approval
  await page.context().close()
  return `endless scribble: ${strokes.flat().length} points, ${JSON.stringify(strokes).length} bytes`
}

const before = async () => {
  const page = await openPage('chromium', 390, 740)
  await page.goto(`${origin}/before/#${await request()}`)
  await page.getByRole('button', { name: 'Sign and approve' }).waitFor()
  const area = await pad(page)
  await middle(page)
  for (const line of name) await stroke(page, 'chromium', await pad(page).then(now => line.map(([x, y]) => [now.x + now.width * x, now.y + now.height * y])))
  await page.screenshot({ path: join(out, 'before-390x740.png') })
  return `live page now, 390x740: field ${Math.round(area.width)}x${Math.round(area.height)}`
}

try {
  const sizes = [['chromium', 320, 568], ['chromium', 360, 640], ['chromium', 390, 740], ['chromium', 430, 800], ['chromium', 640, 300], ['chromium', 844, 340], ['chromium', 820, 1100], ['chromium', 1280, 900],
    ['webkit', 320, 454], ['webkit', 375, 553], ['webkit', 390, 664], ['webkit', 430, 739], ['webkit', 568, 232], ['webkit', 844, 340]].filter(([engine]) => browsers[engine])
  const failures = []
  const run = async (label, work) => { try { console.log(await work()) } catch (error) { failures.push(label); console.error(`FAILED ${label}:`, error.message) } }
  if (browsers.chromium) await run('before', before)
  for (const size of sizes) await run(size.join(' '), () => walk(size))
  if (browsers.chromium) await run('hints Android', () => hints('chromium', 390, 740))
  if (browsers.webkit) await run('hints iPhone', () => hints('webkit', 390, 664))
  if (browsers.chromium) await run('longest', longest)

  // How the order in the live CRM shows a signature from the large field.
  if (browsers.chromium) await run('order', async () => {
    const page = await openPage('chromium', 390, 844), user = (await lab.api('GET', 'auth/me', undefined, lab.token)).data
    await page.addInitScript(auth => localStorage.setItem('alex-crm-auth', auth), JSON.stringify({ token: lab.token, user }))
    await page.goto(`${origin}/`)
    await page.getByText('Nora Whitfield 4', { exact: true }).first().click()
    await page.getByRole('tab', { name: 'Money' }).click()
    await page.locator('.client-approval summary').click()
    const drawing = page.locator('.approval-ink').first()
    await drawing.evaluate(node => node.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(out, 'order.png') })
    const box = await drawing.boundingBox(), line = await drawing.locator('path').boundingBox()
    assert.ok(line.x >= box.x - 1 && line.x + line.width <= box.x + box.width + 1 && line.y >= box.y - 1 && line.y + line.height <= box.y + box.height + 1)
    return `order in the CRM: drawing ${Math.round(line.width)}x${Math.round(line.height)} in ${Math.round(box.width)}x${Math.round(box.height)}`
  })
  assert.deepEqual(problems, [])
  assert.deepEqual(failures, [])
  assert.deepEqual(lab.blocked, [], 'the server asked for nothing outside')
  console.log('Signature field passed')
} finally {
  await Promise.all(Object.values(browsers).map(browser => browser.close()))
  server.close()
  await lab.close()
}
