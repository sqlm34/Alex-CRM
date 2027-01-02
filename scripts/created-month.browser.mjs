// The Statistics page of the patched live site at a phone and a computer width, with the answers of the real server code (STATISTICS_BUNDLE, or the source) on invented orders.
// SITE=<site folder> node scripts/created-month.browser.mjs   Pictures: artifacts/created-month
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { sampleServer } from './fixtures/desktop-sample.mjs'
import { crm, load } from './fixtures/created-month-crm.mjs'

const { db, sql } = await crm(), statistics = load(), answers = {}
await db.exec(`update jobs set payments='[{"id":"p","amount":200,"status":"succeeded","createdAt":"2027-01-01T15:00:00Z"}]' where id='moved'`)
answers['/api/statistics'] = await statistics.readStatistics(sql)
for (const month of ['2026-12', '2027-01']) {
  answers[`/api/statistics/missing-receipts?month=${month}`] = await statistics.readOrdersWithoutReceipts(sql, month)
  for (const status of ['all', 'complete', 'canceled', 'active']) answers[`/api/statistics/orders?month=${month}&status=${status}`] = await statistics.readStatisticsOrders(sql, month, status)
}
await db.close()

const site = resolve(process.env.SITE), out = resolve('artifacts/created-month'), url = 'http://127.0.0.1:5261'
mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url, url).pathname)
  try { response.writeHead(200, { 'Content-Type': types[extname(path)] || 'text/html' }).end(readFileSync(join(site, path === '/' ? 'index.html' : path))) } catch { response.writeHead(404).end() }
}).listen(5261, '127.0.0.1')
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL }), problems = []
try {
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 600, hasTouch: width < 600, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US', reducedMotion: 'reduce' })
    await context.route(address => address.origin !== url, route => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => problems.push(`${width}: ${error.message}`))
    await page.clock.setFixedTime(new Date('2027-01-02T14:20:00Z'))
    await page.addInitScript(`window.demoRole='owner'`)
    await page.addInitScript(sampleServer('https://alex-crm-api.alexeasyrepair.workers.dev'))
    await page.addInitScript(saved => { const send = window.fetch; window.fetch = (address, init) => { const to = new URL(address.url || address, location.href), body = saved[to.pathname + to.search]; return body ? Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })) : send(address, init) } }, answers)
    await page.goto(`${url}/`)
    await page.locator('.schedule-card').first().waitFor()
    if (width < 860) await page.locator('.bottom-tabs').getByRole('button', { name: 'More' }).click()
    await page.locator('.side-nav').getByRole('button', { name: /^Statistics/ }).click()
    const card = name => page.getByRole('region', { name, exact: true }), status = card('Order status'), lists = page.locator('#statistics-status-orders')
    const figures = async expected => {
      await page.getByRole('heading', { name: 'Orders created this month' }).waitFor()
      const numbers = await status.locator('.statistics-toggle b').allTextContents()
      assert.deepEqual([await card('Orders by source').locator('h2 span').textContent(), ...numbers], expected, `${width}`)
    }
    assert.equal(await page.getByLabel('Month', { exact: true }).inputValue(), '2027-01')
    assert.deepEqual(await page.getByLabel('Month', { exact: true }).locator('option').allTextContents(), ['January 2027', 'December 2026'])
    await figures(['1', '1', '0', '0', '1'])
    assert.match(await page.locator('.statistics-hero').textContent(), /\$200\.00/, 'money of January for an order of December')
    await status.getByText('How it is counted').click()
    await page.screenshot({ path: join(out, `${width}-january.png`), fullPage: true })
    await page.getByRole('button', { name: 'Previous month' }).click()
    await figures(['3', '4', '1', '1', '2'])
    await status.getByRole('button', { name: /^All orders/ }).click()
    await lists.locator('.statistics-missing-order').first().waitFor()
    assert.equal(await lists.locator('.statistics-missing-order').count(), 4)
    assert.match(await lists.textContent(), /Created Dec 28, visit Jan 4, Dryer, scheduled/)
    assert.match(await lists.textContent(), /Created Dec 31, visit Jan 3, Oven, scheduled/)
    await page.getByRole('button', { name: /^Orders without a parts receipt/ }).click()
    await page.locator('#statistics-missing-receipts .statistics-missing-order').first().waitFor()
    assert.equal(await page.locator('#statistics-missing-receipts .statistics-missing-order').count(), 2)
    for (const details of await page.getByText('How it is counted').all()) if (!(await details.evaluate(node => node.parentElement.open))) await details.click()
    await page.screenshot({ path: join(out, `${width}-december.png`), fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} scrolls sideways`)
    await context.close()
  }
  assert.deepEqual(problems, [])
  console.log('ok, January and December at 390 and 1280')
} finally { await browser.close(); server.close() }
