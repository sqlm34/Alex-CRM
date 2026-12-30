// Walks the CRM in a real browser at computer sizes, on invented data; nothing leaves this computer.
// BEFORE=<site folder> AFTER=<site folder> node scripts/desktop.browser.mjs [phone|before|tour|large|walk]   Pictures: artifacts/desktop
// The parts can run at the same time; without a name they run one after another.
// Without BEFORE only the walk runs. On a phone both have to look the same to the pixel.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { sampleServer } from './fixtures/desktop-sample.mjs'

const api = 'https://alex-crm-api.alexeasyrepair.workers.dev', out = resolve('artifacts/desktop')
mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const serve = (folder, port) => {
  const site = resolve(folder)
  return createServer((request, response) => {
    const path = normalize(new URL(request.url, 'http://localhost').pathname)
    try { response.writeHead(200, { 'Content-Type': types[extname(path)] || 'text/html' }).end(readFileSync(join(site, path === '/' ? 'index.html' : path))) } catch { response.writeHead(404).end() }
  }).listen(port, '127.0.0.1')
}
const parts = ['phone', 'before', 'tour', 'large', 'walk'], part = process.argv[2], runs = name => !part || part === name
const port = 5201 + 2 * (parts.indexOf(part) + 1)
const before = process.env.BEFORE ? { url: `http://127.0.0.1:${port}`, server: serve(process.env.BEFORE, port) } : null
const after = { url: `http://127.0.0.1:${port + 1}`, server: serve(process.env.AFTER, port + 1) }
const sample = sampleServer(api)
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
const problems = []

async function open(site, width, height, { role = 'owner', touch = width < 600 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US', reducedMotion: 'reduce' })
  await context.route(url => url.origin !== site.url, route => route.abort())
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => problems.push(`${width}: ${error.message}`))
  await page.clock.setFixedTime(new Date('2026-12-30T14:20:00Z'))
  await page.addInitScript(`window.demoRole=${JSON.stringify(role)}`)
  await page.addInitScript(sample)
  await page.addInitScript(() => { const send = window.fetch; window.writes = []; window.fetch = (address, init = {}) => { if (init.method && init.method !== 'GET') window.writes.push(`${init.method} ${new URL(address.url || address).pathname}`); return send(address, init) } })
  await page.goto(`${site.url}/`)
  await page.locator('.schedule-card').first().waitFor()
  await page.waitForTimeout(500)
  return page
}
const menu = (page, name) => page.locator('.side-nav').getByRole('button', { name: new RegExp(`^${name}`) }).click()
const go = async (page, name) => {
  if (page.viewportSize().width > 860) return menu(page, name)
  const tab = page.locator('.bottom-tabs').getByRole('button', { name: new RegExp(`^${name}`) })
  if (await tab.count()) return tab.click()
  await page.locator('.bottom-tabs').getByRole('button', { name: 'More' }).click()
  return menu(page, name)
}
const settle = page => page.waitForTimeout(450)
const shot = async (page, name) => { await settle(page); return page.screenshot({ path: join(out, `${name}.png`) }) }
const fits = async (page, what) => {
  const wide = await page.evaluate(() => { const list = document.querySelector('.job-side-list'); return [document.documentElement.scrollWidth - innerWidth, list ? list.scrollWidth - list.clientWidth : 0] })
  assert.ok(wide.every(extra => extra <= 0), `${what} scrolls sideways: ${wide}`)
}
const right = (page, selector) => page.locator(selector).first().evaluate(element => element.getBoundingClientRect().right)

/** Every main screen, one after another. `see` gets the page and the name of the screen. */
async function tour(page, see) {
  const wide = page.viewportSize().width >= 1120
  await see('schedule')
  await go(page, 'Schedule'); await settle(page)
  await page.locator('.schedule-card .schedule-card-open').nth(2).click(); await page.locator('.job-form').waitFor(); await see('order')
  await page.getByRole('tab', { name: 'Money' }).click(); await see('money')
  await page.getByRole('tab', { name: /^Files/ }).click(); await see('files')
  if (page.viewportSize().width <= 860) await page.getByRole('button', { name: 'Back', exact: true }).click()
  if (page.viewportSize().width > 860 && !wide) await page.locator('.job-head').getByRole('button', { name: 'Back' }).click()
  if (!(await page.getByRole('button', { name: /^History/ }).count())) await go(page, 'Schedule')
  await page.getByRole('button', { name: /^History/ }).click(); await see('history')
  if (page.viewportSize().width <= 860 || !wide) await go(page, 'Schedule')
  await go(page, 'Clients'); await page.locator('.client-profile-card').first().waitFor(); await see('clients')
  if (!(await page.locator('.client-edit-page').count())) await page.locator('.client-profile-card').first().click()
  await page.locator('.client-edit-page').waitFor(); await see('client')
  if (page.viewportSize().width <= 860) await page.locator('.back-topbar').getByRole('button', { name: 'Back' }).click()
  await go(page, 'Calls'); await page.locator('.receptionist-call-card').first().waitFor(); await see('calls')
  if (!(await page.locator('.receptionist-detail-screen').count())) await page.locator('.receptionist-call-card').first().click()
  await page.locator('.receptionist-detail-screen').waitFor(); await see('call')
  if (await page.locator('[data-receptionist-detail-back]').count()) await page.locator('[data-receptionist-detail-back]').click()
  await page.getByRole('button', { name: 'Emily settings' }).click(); await see('emily')
  await page.getByRole('button', { name: /^What Emily books/ }).click(); await see('emily-rules')
  await page.locator('[data-calls-back]').click(); await page.getByRole('button', { name: /^Service area/ }).click(); await see('emily-area')
  await go(page, 'Statistics'); await page.locator('.statistics-chart').waitFor(); await see('statistics')
  await go(page, 'Inventory'); await page.locator('.inventory-part').first().waitFor(); await see('inventory')
  await page.locator('.inventory-part').first().click(); await see('part')
  await page.locator('.inventory-dialog').getByRole('button', { name: 'Close' }).click()
  await go(page, 'Settings'); await page.locator('.owner-page').waitFor(); await see('settings')
  if (page.viewportSize().width > 860) await page.locator('.side-new').click()
  else { await go(page, 'Schedule'); await page.locator('.new-job-tab').click() }
  await page.locator('.new-job-page').waitFor(); await see('new-job')
}

try {
  // The phone and a small tablet keep their look
  if (before && runs('phone')) for (const [width, height] of [[390, 844], [820, 1180]]) {
    // A sound player or a late font can draw one frame differently on the very same site, so a differing screen is looked at again.
    // A real change differs from every picture of the live site in every round.
    const pictures = [new Map(), new Map()]
    let changed
    for (let round = 0; round < 3 && (!changed || changed.length); round++) {
      await Promise.all([before, after].map(async (site, i) => {
        const page = await open(site, width, height, { touch: true })
        await tour(page, async name => { await settle(page); pictures[i].set(name, [...pictures[i].get(name) || [], await page.screenshot()]) })
        await page.context().close()
      }))
      changed = [...pictures[0]].filter(([name, shots]) => !shots.some(shot => pictures[1].get(name).some(other => shot.equals(other)))).map(([name]) => name)
      if (changed.length) console.log('look again at', width, changed)
    }
    for (const name of changed) for (const i of [0, 1]) writeFileSync(join(out, `differs-${width}-${name}-${i ? 'after' : 'live'}.png`), pictures[i].get(name)[0])
    assert.deepEqual(changed, [], `changed at ${width}`)
    console.log('ok the same at', width, pictures[0].size, 'screens')
  }

  // Pictures of what was and what is
  if (before && runs('before')) for (const [width, height] of [[1440, 900], [1920, 1080]]) {
    const page = await open(before, width, height)
    await tour(page, name => shot(page, `before-${width}-${name}`))
    await page.context().close()
  }
  for (const [width, height] of [...(runs('tour') ? [[1000, 720], [1130, 720], [1366, 768]] : []), ...(runs('large') ? [[1440, 900], [1920, 1080], [2560, 1440]] : [])]) {
    const page = await open(after, width, height)
    await tour(page, async name => { await shot(page, `after-${width}-${name}`); await fits(page, `${name} at ${width}`) })
    assert.deepEqual(await page.evaluate(() => window.writes.filter(line => !/heartbeat|calls-seen|past-orders\/find|offline|push-tokens/.test(line))), [], 'looking around must not save anything')
    await page.context().close()
    console.log('ok tour', width)
  }

  if (runs('walk')) {
  const page = await open(after, 1440, 900), y = () => page.evaluate(() => scrollY)
  const list = page.locator('.job-side-list'), number = () => page.locator('.job-number').innerText()
  // Opening: the schedule on the left, the next visit already open, nothing left empty on the right
  await page.locator('.job-summary').waitFor()
  assert.equal(await page.locator('.job-summary h1').innerText(), await list.locator('.schedule-card.next strong').innerText())
  assert.equal(await list.locator('.schedule-card.selected').count(), 1)
  assert.ok(await right(page, '.job-tabs') > 1380, 'the order has to reach the right side')
  // Another order opens without the list moving
  await list.evaluate(node => { node.scrollTop = 420 }); await settle(page)
  const place = await list.evaluate(node => node.scrollTop), wanted = list.locator('.schedule-card').nth(await list.evaluate(node => [...node.querySelectorAll('.schedule-card')].findIndex(card => card.getBoundingClientRect().top > 420)))
  await wanted.locator('.schedule-card-open').click(); await settle(page)
  assert.equal(await list.evaluate(node => node.scrollTop), place, 'the list moved')
  assert.equal(await page.locator('.job-summary h1').innerText(), await wanted.locator('strong').innerText())
  // The date strip works in the column: a tap brings the day to the top, scrolling marks the day
  const marked = () => list.locator('.week-days [aria-pressed=true]').getAttribute('aria-label')
  await list.locator('.week-days button').nth(6).click(); await page.waitForTimeout(900)
  assert.match(await marked(), /^Sunday, January 3/)
  await list.getByRole('button', { name: 'Next week' }).click(); await page.waitForTimeout(900)
  assert.match(await marked(), /^Monday, January 4/)
  const gap = await list.evaluate(node => node.querySelector('[data-day="2027-01-04"]').getBoundingClientRect().top - node.querySelector('.schedule-topbar').getBoundingClientRect().bottom)
  assert.ok(Math.abs(gap) <= 2, `the day is ${gap} px from its place`)
  await list.evaluate(node => node.scrollTo(0, node.querySelector('[data-day="2027-01-07"]').offsetTop - node.querySelector('.schedule-topbar').offsetHeight + 6)); await page.waitForTimeout(700)
  assert.match(await marked(), /^Thursday, January 7/, 'the date has to follow the column')
  await list.getByRole('button', { name: 'Today', exact: true }).click(); await page.waitForTimeout(900); assert.match(await marked(), /^Wednesday, December 30/)
  assert.equal(await y(), 0, 'the page itself moved')
  // Search and History change the list and leave the order open
  const kept = await number()
  await list.getByRole('button', { name: 'Search orders' }).click(); await page.getByRole('searchbox', { name: 'Search orders' }).fill('Hugo'); await settle(page)
  assert.ok((await list.locator('.schedule-card-customer').allInnerTexts()).every(name => name === 'Hugo Castellan')); assert.equal(await number(), kept)
  await list.getByRole('button', { name: /^History/ }).click(); await list.locator('.history-card').first().waitFor(); assert.equal(await number(), kept)
  await list.getByRole('button', { name: 'Close search' }).click(); await list.getByRole('button', { name: 'Canceled', exact: true }).click(); await list.locator('.history-card button').first().click(); await settle(page)
  assert.notEqual(await number(), kept); assert.equal(await list.locator('.history-card.selected').count(), 1)
  await list.getByRole('button', { name: 'All', exact: true }).click(); await list.getByRole('button', { name: /^Upcoming/ }).click(); await list.locator('.schedule-card').nth(1).locator('.schedule-card-open').click()
  // Unsaved text is not lost by a click in the list
  await settle(page)
  await page.evaluate(() => { window.asked = []; window.yes = false; window.confirm = question => { window.asked.push(question); return window.yes } })
  const asked = () => page.evaluate(() => window.asked.splice(0))
  await page.getByLabel('Job text', { exact: true }).fill('Pump is worn')
  for (const leave of [() => list.locator('.schedule-card').nth(3).locator('.schedule-card-open').click(), () => menu(page, 'Clients'), () => page.locator('.side-new').click()]) {
    await leave(); await settle(page); assert.deepEqual(await asked(), ['Discard unsaved job changes?'])
  }
  assert.equal(await page.getByLabel('Job text', { exact: true }).inputValue(), 'Pump is worn')
  await page.locator('.job-next').getByRole('button', { name: 'Save changes' }).click(); await settle(page)
  assert.ok(await page.evaluate(() => window.writes.some(line => /^PATCH \/api\/jobs\//.test(line))))
  // Status, payment and visit windows open over everything and close
  await page.locator('.status-button').click(); await shot(page, 'after-status'); await page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('tab', { name: 'Money' }).click(); await page.getByRole('button', { name: 'Take payment', exact: true }).first().click(); await shot(page, 'after-payment')
  await page.locator('.payment-modal').getByRole('button', { name: /^Cancel|^Close/ }).first().click()
  await page.getByRole('button', { name: 'Invoice', exact: true }).click(); await shot(page, 'after-invoice'); await page.keyboard.press('Escape'); await settle(page)
  if (await page.locator('.invoice-preview').count()) await page.locator('.invoice-preview').getByRole('button', { name: /Close/ }).first().click()
  await page.getByRole('tab', { name: 'Job', exact: true }).click(); await page.getByRole('button', { name: /Change date or time/ }).click(); await shot(page, 'after-visit'); await page.locator('.schedule-modal').getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: /^Find parts/ }).click(); await shot(page, 'after-parts'); await page.locator('.parts-screen').getByRole('button', { name: /Close/ }).first().click()
  // The menu folds into icons, names show on hover, the choice stays after a reload
  const wideList = await list.evaluate(node => node.getBoundingClientRect().left)
  await page.getByRole('button', { name: 'Collapse menu' }).click(); await settle(page)
  assert.equal(await list.evaluate(node => node.getBoundingClientRect().left), 72); assert.ok(wideList > 200)
  await page.locator('.side-nav button').nth(3).hover(); await shot(page, 'after-menu-icons')
  for (const name of ['Schedule', 'Clients', 'Calls', 'Statistics', 'Inventory', 'Time off', 'Settings']) assert.equal(await page.locator('.side-nav').getByRole('button', { name: new RegExp(`^${name}`) }).count(), 1, name)
  await page.reload(); await page.locator('.job-summary').waitFor(); assert.equal(await list.evaluate(node => node.getBoundingClientRect().left), 72)
  await menu(page, 'Statistics'); await page.locator('.statistics-chart').waitFor(); await shot(page, 'after-menu-icons-statistics')
  await page.getByRole('button', { name: 'Expand menu' }).click(); await settle(page); assert.equal(await page.locator('.sidebar').evaluate(node => node.offsetWidth) > 200, true)
  // Clients: the list stays, an order of the client opens beside it, Back returns to the same client
  await menu(page, 'Clients'); await page.locator('.client-edit-page').waitFor()
  await list.locator('.client-profile-card').nth(4).click(); await settle(page)
  const person = await page.locator('.client-edit-page h1').innerText()
  assert.equal(person, await list.locator('[aria-current=true] strong').innerText())
  await page.locator('.client-order-card').first().click(); await page.locator('.job-summary').waitFor(); assert.ok(await list.locator('.clients-page').isVisible())
  await page.locator('.job-head').getByRole('button', { name: 'Back' }).click(); await page.locator('.client-edit-page').waitFor(); assert.equal(await page.locator('.client-edit-page h1').innerText(), person)
  await list.getByRole('searchbox').fill('Felix'); await list.locator('.client-directory-card').first().click(); await settle(page); assert.match(await page.locator('.client-edit-page h1').innerText(), /^Felix/)
  await page.locator('.client-edit-panel').getByLabel('Email').fill('felix@example.com'); await page.locator('.client-edit-panel').getByRole('button', { name: 'Save' }).click(); await settle(page)
  assert.ok(await page.evaluate(() => window.writes.some(line => /^PATCH \/api\/clients\//.test(line))))
  // Open client from an order
  await menu(page, 'Schedule'); await page.locator('.job-summary').waitFor(); await page.getByRole('button', { name: 'Open client' }).click(); await page.locator('.client-edit-page').waitFor(); assert.ok(await list.locator('.clients-page').isVisible())
  // Calls open on All with the newest call open. In Call back another opens on a click, a handled one leaves the list
  await menu(page, 'Calls'); await page.locator('.receptionist-detail-screen').waitFor()
  assert.equal(await page.getByRole('button', { name: 'All', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.locator('.ui-seg').getByRole('button', { name: /^Call back/ }).click(); await page.locator('.receptionist-detail-screen').waitFor()
  const waiting = await page.locator('.receptionist-call-card').count()
  await page.locator('.receptionist-call-card').nth(1).click(); await settle(page); assert.equal(await page.locator('.receptionist-detail-screen h2').innerText(), await page.locator('.receptionist-call-card').nth(1).locator('strong').innerText())
  await page.getByRole('button', { name: /^Mark as handled/ }).click(); await page.waitForTimeout(900); assert.equal(await page.locator('.receptionist-call-card').count(), waiting - 1); assert.equal(await page.locator('.receptionist-detail-screen').count(), 1)
  await page.getByRole('button', { name: 'All', exact: true }).click(); await page.locator('.receptionist-call-card').first().click(); await page.getByRole('button', { name: 'Open order' }).click(); await page.locator('.job-summary').waitFor()
  await page.locator('.job-head').getByRole('button', { name: 'Back' }).click(); await page.locator('.receptionist-detail-screen').waitFor()
  // A new job is written beside the schedule and opens after saving
  await page.locator('.side-new').click(); await page.locator('.new-job-page').waitFor(); assert.ok(await list.locator('.schedule-topbar').isVisible())
  await page.locator('#new-job').getByLabel('Customer').fill('Nadia Brandt'); await page.locator('#new-job').getByLabel('Phone').fill('3175550188'); await page.locator('#new-job').getByLabel('Address').fill('12 Sample Way, Carmel, IN 46032'); await page.locator('#new-job').getByLabel('Appliance').fill('GE oven')
  await page.locator('#new-job').getByLabel('Date').fill('2027-01-20'); await page.getByRole('button', { name: 'Save job' }).click(); await page.locator('.job-summary').waitFor()
  assert.match(await page.locator('.job-summary').innerText(), /Nadia Brandt/); assert.equal(await list.locator('.schedule-card.selected .schedule-card-customer').innerText(), 'Nadia Brandt')
  // Done moves it to History and it stays open
  await page.locator('.status-button').click(); await page.locator('dialog[open]').getByRole('button', { name: 'Done', exact: true }).click(); await settle(page); assert.match(await page.locator('.job-summary').innerText(), /Nadia Brandt/)
  assert.equal(await list.locator('.schedule-card-customer', { hasText: 'Nadia Brandt' }).count(), 0)
  // Deleting opens the next visit
  await page.locator('.job-head').getByRole('button', { name: 'More actions' }).click(); await page.evaluate(() => { window.confirm = () => true }); await page.getByRole('button', { name: 'Delete order' }).click(); await page.waitForTimeout(700)
  assert.equal(await page.locator('.job-summary h1').innerText(), await list.locator('.schedule-card.next strong').innerText())
  // Narrowing and widening the window keeps the order
  const open1 = await number(); await page.setViewportSize({ width: 800, height: 900 }); await settle(page); assert.equal(await number(), open1); assert.equal(await list.count(), 0)
  await page.locator('.job-head').getByRole('button', { name: 'Back' }).click(); await page.locator('.bottom-tabs').waitFor(); await page.setViewportSize({ width: 1440, height: 900 }); await page.locator('.job-summary').waitFor(); assert.equal(await list.count(), 1)
  await menu(page, 'Time off'); await shot(page, 'after-time-off'); await page.context().close()
  console.log('ok walk')

  // A technician: no calls, statistics or stock, the schedule is the same
  const tech = await open(after, 1440, 900, { role: 'technician' }); await tech.locator('.job-summary').waitFor(); assert.equal(await tech.locator('.side-nav').getByRole('button', { name: /^Calls|^Statistics|^Inventory/ }).count(), 0); await tech.context().close()
  }
  assert.deepEqual(problems, [])
  console.log('ok', part || 'all')
} catch (error) {
  for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: join(out, `failed-${part || 'all'}.png`) }).catch(() => undefined)
  throw error
} finally { await browser.close(); before?.server.close(); after.server.close() }
