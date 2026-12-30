// Walks the marks Ordered and Got Parts in a real browser: the site folder that would be released and the real Worker on an in-memory database.
// Every person and price is invented and nothing leaves this computer.
// SITE=<folder> APPROVAL_WORKER=<bundle> node scripts/part-marks.browser.mjs [name]   Pictures: artifacts/part-marks/<name>
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { createLab } from './fixtures/approval-lab.mjs'

const name = process.argv[2] || 'walk', site = resolve(process.env.SITE), out = resolve('artifacts/part-marks', name)
mkdirSync(out, { recursive: true })
const api = 'https://alex-crm-api.alexeasyrepair.workers.dev'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url, 'http://localhost').pathname)
  try { response.writeHead(200, { 'Content-Type': types[extname(path)] || 'text/html' }).end(readFileSync(join(site, path === '/' ? 'index.html' : path))) } catch { response.writeHead(404).end() }
})
await new Promise(done => server.listen(0, '127.0.0.1', done))
const origin = `http://127.0.0.1:${server.address().port}`

const lab = await createLab()
for (const [id, customer, day, window, status, appliance, issue, address] of [
  ['M-1', 'Nora Whitfield', 0, '9:00 AM - 11:00 AM', 'in_progress', 'Whirlpool washer', 'Will not drain, water stays in the drum', '418 Cedar Bend Dr, Carmel, IN 46032'],
  ['M-2', 'Caleb Ostrander', 0, '1:00 PM - 3:00 PM', 'scheduled', 'LG dryer', 'Runs, no heat', '5120 Lantern Rd, Fishers, IN 46038'],
  ['M-3', 'Imogen Tarrant', 1, '9:00 AM - 11:00 AM', 'scheduled', 'Samsung refrigerator', 'Warm on top', '19 Quarry Stone Ct, Noblesville, IN 46062'],
  ['M-4', 'Desmond Achterberg', 1, '11:00 AM - 1:00 PM', 'scheduled', 'Bosch dishwasher', 'Error E15', '844 Birch Hollow, Westfield, IN 46074'],
  ['M-5', 'Leila Haddad', -6, '1:00 PM - 3:00 PM', 'complete', 'GE dishwasher', 'Leaves water at the bottom', '2270 Juniper Trl, Zionsville, IN 46077'],
  ['M-6', 'Owen Lindqvist', -9, '9:00 AM - 11:00 AM', 'canceled', 'Maytag washer', 'Does not fill', '61 Tall Reed Dr, Carmel, IN 46033'],
]) {
  await lab.addJob(id, [['Drain pump', 16500], ['Labor', 17500]], { customer, status })
  await lab.db.query('update jobs set service_date = service_date + $2::int, service_window = $3, appliance = $4, issue = $5, address = $6, phone = $7 where id = $1', [id, day, window, appliance, issue, address, `(317) 555-014${id.at(-1)}`])
}
const set = (id, mark, on = true) => lab.api('POST', `jobs/${id}/part-marks`, { mark, on }, lab.token)
await set('M-3', 'ordered')
for (const mark of ['ordered', 'got']) { await set('M-4', mark); await set('M-5', mark) }
await set('M-6', 'ordered')
const jobs = async () => JSON.stringify((await lab.db.query('select * from jobs order by id')).rows), untouched = await jobs()
const saved = async id => (await lab.api('GET', 'part-marks', undefined, lab.token)).data.marks[id]

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
const problems = []
let answerMarks = null // instead of the server: 'broken' or 'old'
async function open(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width < 600 ? 2 : 1, isMobile: width < 600, hasTouch: width < 600, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US', reducedMotion: 'reduce' })
  await context.route(url => url.origin !== origin, async route => {
    const request = route.request()
    if (!request.url().startsWith(`${api}/`)) return route.abort()
    const headers = { 'Access-Control-Allow-Origin': origin, 'Content-Type': 'application/json' }
    if (request.method() !== 'OPTIONS' && request.url().includes('part-marks') && answerMarks) return route.fulfill(answerMarks === 'old' ? { status: 404, headers, body: '{"error":"Not found"}' } : { status: 500, headers, body: '{"error":"The server is resting"}' })
    const answer = await lab.handle(new Request(request.url(), { method: request.method(), headers: request.headers(), body: ['GET', 'HEAD', 'OPTIONS'].includes(request.method()) ? undefined : request.postData() }))
    await route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) })
    await lab.settle()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => problems.push(error.message))
  await page.addInitScript(auth => localStorage.setItem('alex-crm-auth', auth), JSON.stringify({ token: lab.token, user: (await lab.api('GET', 'auth/me', undefined, lab.token)).data }))
  await page.goto(`${origin}/`)
  await page.locator('.schedule-card').first().waitFor()
  return page
}
const shot = async (page, title) => { await page.waitForTimeout(400); await page.screenshot({ path: join(out, `${title}.png`) }) }
const fits = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways')
const card = (page, customer) => page.locator('.schedule-card', { hasText: customer })
const tags = async place => { await place.waitFor(); return place.locator('.ui-tag.part-mark').allInnerTexts() }
const button = (page, label) => page.locator('.part-marks').getByRole('button', { name: label })
const pressed = page => page.locator('.part-marks button').evaluateAll(all => all.map(one => one.getAttribute('aria-pressed') === 'true'))
const until = async (check, what) => { for (let i = 0; i < 60; i++) { if (await check()) return; await new Promise(done => setTimeout(done, 100)) } assert.fail(what) }
const colors = place => place.evaluate(one => [getComputedStyle(one).backgroundColor, getComputedStyle(one).color])

try {
  const phone = await open(390, 844)
  await card(phone, 'Imogen Tarrant').locator('.part-mark').first().waitFor()
  assert.deepEqual([await tags(card(phone, 'Nora Whitfield')), await tags(card(phone, 'Imogen Tarrant')), await tags(card(phone, 'Desmond Achterberg'))], [[], ['Ordered'], ['Ordered', 'Got Parts']])
  await fits(phone)

  await phone.getByText('Nora Whitfield').first().click()
  await button(phone, 'Ordered').waitFor()
  assert.deepEqual(await pressed(phone), [false, false])
  await fits(phone)
  await shot(phone, '1-order-without-marks')
  await button(phone, 'Ordered').click()
  await until(async () => (await saved('M-1'))?.ordered, 'Ordered was not saved')
  assert.deepEqual(await pressed(phone), [true, false])
  await shot(phone, '2-ordered')
  await button(phone, 'Got Parts').click()
  await until(async () => (await saved('M-1'))?.got, 'Got Parts was not saved')
  assert.deepEqual(await saved('M-1'), { ordered: true, got: true })
  assert.deepEqual([await colors(button(phone, 'Ordered')), await colors(button(phone, 'Got Parts'))], [['rgb(55, 211, 77)', 'rgb(6, 41, 13)'], ['rgb(25, 130, 24)', 'rgb(255, 255, 255)']])
  await shot(phone, '3-got-parts')
  await phone.getByRole('tab', { name: 'Money' }).click()
  await button(phone, 'Got Parts').waitFor()
  await shot(phone, '4-money')
  // A tap by mistake is taken back the same way.
  await button(phone, 'Got Parts').click()
  await until(async () => !(await saved('M-1')).got, 'Got Parts was not taken off')
  assert.deepEqual(await pressed(phone), [true, false])

  // The server refuses: the mark goes back and the reason is shown.
  answerMarks = 'broken'
  await button(phone, 'Got Parts').click()
  await phone.locator('.part-marks').getByRole('alert').waitFor()
  assert.deepEqual(await pressed(phone), [true, false])
  answerMarks = null

  await phone.locator('.job-head').getByRole('button', { name: 'Back' }).click()
  await until(async () => (await tags(card(phone, 'Nora Whitfield'))).join() === 'Ordered', 'the list does not show the new mark')
  assert.deepEqual(await colors(card(phone, 'Nora Whitfield').locator('.part-mark')), ['rgb(55, 211, 77)', 'rgb(6, 41, 13)'], 'the same colour on the dark card of the next visit')
  await fits(phone)
  await phone.evaluate(() => scrollTo(0, 0))
  await shot(phone, '5-upcoming')
  // Set on another device: shown when this one is looked at again.
  await set('M-2', 'ordered')
  await phone.evaluate(() => window.dispatchEvent(new Event('focus')))
  await until(async () => (await tags(card(phone, 'Caleb Ostrander'))).join() === 'Ordered', 'a mark from another device does not arrive')

  await phone.getByRole('button', { name: /^History/ }).click()
  const past = customer => phone.locator('.history-card', { hasText: customer })
  assert.deepEqual([await tags(past('Leila Haddad')), await tags(past('Owen Lindqvist'))], [['Ordered', 'Got Parts'], ['Ordered']])
  await fits(phone)
  await shot(phone, '6-history')
  await past('Leila Haddad').click()
  await phone.getByRole('button', { name: 'Open client' }).click()
  assert.deepEqual(await tags(phone.locator('.client-order-card').first()), ['Ordered', 'Got Parts'])
  await fits(phone)
  await shot(phone, '7-client')
  await phone.context().close()

  const small = await open(320, 640)
  await fits(small)
  await small.getByText('Desmond Achterberg').first().click()
  await button(small, 'Ordered').waitFor()
  await fits(small)
  await small.context().close()

  const computer = await open(1440, 900)
  await fits(computer)
  if (await computer.locator('.part-marks').count() === 0) await shot(computer, '8-computer-list')
  await computer.getByText('Desmond Achterberg').first().click()
  await until(async () => (await computer.locator('.job-summary').innerText()).includes('Desmond') && (await pressed(computer)).join() === 'true,true', 'the marks of the open order')
  await fits(computer)
  await shot(computer, '9-computer-order')
  await computer.context().close()

  // An older server: nothing about marks is shown and the CRM works as before.
  answerMarks = 'old'
  const older = await open(390, 844)
  await older.waitForTimeout(500)
  assert.equal(await older.locator('.part-mark').count(), 0)
  await older.getByText('Nora Whitfield').first().click()
  await older.locator('.job-form').waitFor()
  assert.equal(await older.locator('.part-marks').count(), 0)
  await older.context().close()

  assert.equal(await jobs(), untouched, 'the orders themselves are not touched')
  assert.deepEqual(problems, [])
  console.log('ok', name)
} catch (error) {
  for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: join(out, 'failed.png') }).catch(() => {})
  throw error
} finally {
  await browser.close()
  server.close()
  await lab.close()
}
