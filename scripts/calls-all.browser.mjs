// Opens Calls in a real browser: it has to start on All. All people are invented, nothing leaves this computer.
// SITE=<folder with index.html> [EXPECT_OLD=1] [CHANNEL=chrome] node scripts/calls-all.browser.mjs
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'

const site = resolve(process.env.SITE), out = resolve('artifacts/calls-all'), origin = 'http://127.0.0.1:5193', old = Boolean(process.env.EXPECT_OLD)
mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' }
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url, origin).pathname)
  try { response.writeHead(200, { 'Content-Type': types[extname(path)] || 'text/html' }).end(readFileSync(join(site, path === '/' ? 'index.html' : path))) } catch { response.writeHead(404).end() }
}).listen(5193, '127.0.0.1')

const owner = { id: 'owner-test', email: 'owner@example.com', name: 'Owner', role: 'owner', approved: true }
const settings = { enabled: true, testMode: false, appliances: ['Washer'], publicPhone: '', transferPhone: '', serviceZips: ['46032'], zipCoverage: {} }
const call = (id, customer, more = {}) => ({ id, customer, provider: 'retell', started_at: `2026-12-30T1${id.at(-1)}:00:00Z`, outcome: 'completed', summary: 'Sample', phone_last_four: '0123', reason: 'Washer', callback_status: null, channel: 'phone', duration_ms: 60000, ...more })
const everyone = [
  call('c1', 'Booked person', { job_id: 'j1' }), call('c2', 'Waiting one', { callback_status: 'pending' }), call('c3', 'Waiting two', { callback_status: 'pending' }),
  call('c4', 'Sales person', { callback_status: 'pending', support_category: 'business_solicitation' }), call('c5', 'Plain caller'),
]
const left = [call('c6', 'Left early', { callback_status: 'pending', callback_kind: 'abandoned' })]

const browser = await chromium.launch({ channel: process.env.CHANNEL })
const problems = []
async function open(width, height, calls) {
  const phone = width < 600
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US' })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => problems.push(error.message))
  await page.addInitScript(user => localStorage.setItem('alex-crm-auth', JSON.stringify({ token: 'test-only', user })), owner)
  await page.route(url => url.origin !== origin || url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname, one = path.match(/^\/api\/receptionist\/calls\/(c\d)$/)
    if (!path.startsWith('/api/')) return route.abort()
    const json = path === '/api/auth/me' ? owner : path === '/api/receptionist/diagnostics' ? { schemaReady: true, environmentEnabled: true } : path === '/api/receptionist/settings' ? settings
      : path === '/api/receptionist/calls' ? calls : path === '/api/receptionist/abandoned' ? left : path === '/api/receptionist/stats' ? { new_calls: 3, total_calls: calls.length, booked_calls: 1, pending_callbacks: 2 }
        : path === '/api/receptionist/calls-seen' ? { new_calls: 0 } : one ? calls.find(item => item.id === one[1]) : path.endsWith('/recording') ? { available: false, reason: 'No recording' } : []
    return route.fulfill({ json, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto(`${origin}/`)
  await page.locator('nav button:visible', { hasText: 'Calls' }).first().waitFor()
  return page
}
const toCalls = page => page.locator('nav button:visible', { hasText: 'Calls' }).first().click()
const tabs = page => page.locator('.receptionist-controls .ui-seg button').evaluateAll(nodes => nodes.map(node => `${node.getAttribute('aria-pressed') === 'true' ? '*' : ''}${node.textContent}`).join(' | '))
const names = page => page.locator('.receptionist-call-card strong').allInnerTexts().then(list => list.sort().join(', '))
const everyName = everyone.map(item => item.customer).sort().join(', ')

try {
  for (const [width, height] of [[360, 740], [390, 844], [900, 800], [1280, 900], [1600, 1000]]) {
    const page = await open(width, height, everyone)
    // Every state of the four buttons from the first moment
    await page.evaluate(() => { window.states = []; new MutationObserver(() => { const now = document.querySelector('.receptionist-controls .ui-seg [aria-pressed=true]')?.textContent.replace(/ \d+$/, ''); if (now && window.states.at(-1) !== now) window.states.push(now) }).observe(document.body, { subtree: true, childList: true, attributes: true }) })
    await toCalls(page)
    await page.locator('.receptionist-call-card').first().waitFor()
    await page.waitForTimeout(400)
    if (old) { assert.equal(await tabs(page), '*Call back 2 | All | Hung up | Sales'); console.log('old site opens on Call back', width); await page.context().close(); continue }
    assert.equal(await tabs(page), 'Call back 2 | *All | Hung up | Sales'); assert.equal(await names(page), everyName)
    assert.deepEqual(await page.evaluate(() => window.states), ['All'], 'it never jumps between the buttons')
    await page.screenshot({ path: join(out, `${width}-calls.png`) })
    // Each button still shows its own calls, and a refresh does not move the person away
    const choose = label => page.locator('.receptionist-controls .ui-seg button', { hasText: label }).click()
    await choose('Call back'); assert.equal(await names(page), 'Waiting one, Waiting two')
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('alex-push-sync', { detail: { event: 'receptionist_callback', call_id: 'c2' } }))); await page.waitForTimeout(500)
    assert.equal(await tabs(page), '*Call back 2 | All | Hung up | Sales', 'a new call must not switch the button')
    await choose('Hung up'); assert.equal(await names(page), 'Left early')
    await choose('Sales'); assert.equal(await names(page), 'Sales person')
    // Emily settings and back, then another page and back
    await page.getByRole('button', { name: 'Emily settings' }).click(); await page.getByRole('button', { name: 'Back to calls' }).click()
    assert.equal(await tabs(page), 'Call back 2 | *All | Hung up | Sales', 'after Emily settings')
    await choose('Call back'); await page.locator('nav button:visible', { hasText: 'Schedule' }).first().click(); await toCalls(page); await page.locator('.receptionist-call-card').first().waitFor()
    assert.equal(await tabs(page), 'Call back 2 | *All | Hung up | Sales', 'after another page')
    // A tapped notification still opens its own call
    await page.locator('nav button:visible', { hasText: 'Schedule' }).first().click(); await page.waitForTimeout(200)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('alex-push-sync', { detail: { event: 'receptionist_callback', call_id: 'c3', opened: true } })))
    await page.locator('dialog.receptionist-detail-screen[open] h2', { hasText: 'Waiting two' }).waitFor()
    await page.locator('dialog.receptionist-detail-screen[open] [data-receptionist-detail-back]').click(); assert.equal(await tabs(page), 'Call back 2 | *All | Hung up | Sales', 'after the notification')
    // What happens on the next visit to Calls (same before and after this change)
    await page.locator('nav button:visible', { hasText: 'Schedule' }).first().click(); await toCalls(page); await page.waitForTimeout(700)
    console.log('the call from the notification opens again on the next visit:', await page.locator('dialog.receptionist-detail-screen[open]').count() === 1)
    await page.context().close()
    const nobody = await open(width, height, [everyone[0], everyone[4]])
    await toCalls(nobody); await nobody.locator('.receptionist-call-card').first().waitFor()
    assert.equal(await tabs(nobody), 'Call back | *All | Hung up | Sales', 'nobody waiting')
    await nobody.context().close(); console.log('ok', width)
  }
  assert.deepEqual(problems, [])
} finally { await browser.close(); server.close() }
