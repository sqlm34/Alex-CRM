// Walks Paid, Part paid and Refund in a real browser: the site folder that would be released and the real Worker on an in-memory database.
// Every person and price is invented and nothing leaves this computer.
// SITE=<folder> APPROVAL_WORKER=<bundle> node scripts/line-payments.browser.mjs [name]   Pictures: artifacts/line-payments/<name>
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { createLab, signature } from './fixtures/approval-lab.mjs'

const name = process.argv[2] || 'walk', site = resolve(process.env.SITE), out = resolve('artifacts/line-payments', name)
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
for (const [id, customer, lines] of [
  ['P-1', 'Nora Whitfield', [['Drain pump', 16500], ['Labor', 17500]]],
  ['P-2', 'Caleb Ostrander', [['Heating element', 9500], ['Labor', 16000]]],
  ['P-3', 'Imogen Tarrant', [['Door hinge kit', 12000], ['Labor', 18000]]],
  ['P-4', 'Desmond Achterberg', [['Water valve', 8000], ['Labor', 15000]]],
  ['P-5', 'Leila Haddad', [['Control board', 21000], ['Labor', 19000]]],
  ['P-6', 'Owen Lindqvist', [['Belt', 4000], ['Labor', 14000]]],
  ['P-7', 'Greta Solheim', []],
]) await lab.addJob(id, lines, { customer })
await lab.pay('P-4', 8000)
await lab.db.query("update jobs set invoice = 215.5 where id = 'P-7'")
// Labor with a discount and tax: the line price already holds both.
const items = (await lab.db.query("select finance_items from jobs where id = 'P-6'")).rows[0].finance_items
Object.assign(items[1], { discountCents: 1000, taxable: true, taxRateBps: 700, lineTotalCents: 13910, amount: 139.1 })
await lab.db.query("update jobs set finance_items = $1, invoice = 179.1 where id = 'P-6'", [JSON.stringify(items)])
const row = async id => (await lab.db.query('select payments, finance_items, paid from jobs where id = $1', [id])).rows[0]
const kept = async id => (await lab.api('GET', `jobs/${id}/payment-lines`, undefined, lab.token)).data

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
const problems = []
let answerLines = null // instead of the server: 'broken' or 'old'
async function open(width, height, app = false) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width < 600 ? 2 : 1, isMobile: width < 600, hasTouch: width < 600, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US', reducedMotion: 'reduce' })
  await context.route(url => url.origin !== origin, async route => {
    const request = route.request(), url = request.url(), headers = { 'Access-Control-Allow-Origin': origin, 'Content-Type': 'application/json' }
    if (!url.startsWith(`${api}/`)) return route.abort()
    const reply = value => route.fulfill({ status: 200, headers, body: JSON.stringify(value) })
    if (request.method() !== 'OPTIONS') {
      if (url.includes('payment-lines') && answerLines) return answerLines === 'old' ? route.fulfill({ status: 404, headers, body: '{"error":"Not found"}' }) : route.fulfill({ status: 500, headers, body: '{"error":"The server is resting"}' })
      // Tap to Pay: Stripe is not asked. The payment gets into the order the way the server writes it after Stripe confirms.
      if (app && url.endsWith('/api/stripe/terminal/config')) return reply({ ready: true, paymentAttemptsEnabled: true, locationId: 'tml_invented', currency: 'usd' })
      if (app && url.endsWith('/verify')) {
        const { payments } = await row('P-5')
        await lab.db.query("update jobs set payments = $1 where id = 'P-5'", [JSON.stringify([...payments || [], { id: crypto.randomUUID(), amount: tapped / 100, createdAt: new Date().toISOString(), method: 'Tap to Pay', source: 'stripe_terminal', paymentIntentId: 'pi_invented', status: 'succeeded' }])])
        return reply({ recorded: true, attempt: { id: 'attempt', internalStatus: 'recorded' }, job: (await lab.api('GET', 'jobs/P-5', undefined, lab.token)).data })
      }
      if (app && url.endsWith('/api/stripe/terminal/attempts')) { tapped = request.postDataJSON().amountCents; return reply({ attempt: { id: 'attempt', paymentIntentId: 'pi_invented', internalStatus: 'reserved' }, clientSecret: 'invented' }) }
    }
    const answer = await lab.handle(new Request(url, { method: request.method(), headers: request.headers(), body: ['GET', 'HEAD', 'OPTIONS'].includes(request.method()) ? undefined : request.postData() }))
    if (app) asked.push(`${request.method()} ${url.slice(api.length)} ${answer.status}`)
    await route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) })
    await lab.settle()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  if (!app) page.on('pageerror', error => problems.push(error.message))
  else {
    const at = Date.now(), note = text => asked.push(`${Date.now() - at} ${text}`)
    page.on('framenavigated', frame => note(`opened ${frame.url()}`))
    page.on('request', request => { if (request.url().startsWith(api)) note(`asks ${request.method()} ${request.url().slice(api.length)}`) })
    page.on('requestfailed', request => note(`failed ${request.url()} ${request.failure()?.errorText}`))
    page.on('pageerror', error => note(`page error ${error.message}`))
    page.on('console', message => { if (message.type() === 'error') note(`console ${message.text().slice(0, 300)}`) })
  }
  if (app) await page.addInitScript(() => {
    const reader = { enableBluetooth: { enabled: true }, getCapabilities: { stripePaymentProtocolVersion: 2, supportsExternalClientSecret: true }, collectPayment: { paymentIntentId: 'pi_invented', status: 'succeeded' } }
    window.androidBridge = {}
    // The app's own plugins answer too, as on a phone. Without them the page would load their web versions, and those bring an old copy of the CRM.
    const plugin = (name, methods) => ({ name, methods: [...methods.map(name => ({ name, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener' }] })
    window.Capacitor = {
      PluginHeaders: [plugin('StripeTerminal', Object.keys(reader)), plugin('App', ['exitApp']), ...['PushNotifications', 'LocalNotifications'].map(name => plugin(name, ['checkPermissions', 'requestPermissions', 'createChannel', 'register', 'unregister', 'schedule', 'deleteChannel']))],
      nativePromise: async (plugin, method) => reader[method] || { display: 'denied', receive: 'denied' }, nativeCallback: async () => 'listener',
    }
  })
  await page.addInitScript(auth => localStorage.setItem('alex-crm-auth', auth), JSON.stringify({ token: lab.token, user: (await lab.api('GET', 'auth/me', undefined, lab.token)).data }))
  await page.goto(`${origin}/`)
  await page.locator('.schedule-card').first().waitFor()
  return page
}
let tapped = 0
const asked = [] // what the phone app asked the server, for a failed walk
const shot = async (page, title) => { await page.locator('.toast-banner').waitFor({ state: 'detached' }); await page.waitForTimeout(400); await page.screenshot({ path: join(out, `${title}.png`) }) }
const fits = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways')
const until = async (check, what) => { let last; for (let i = 0; i < 60; i++) { last = await check(); if (last === true) return; await new Promise(done => setTimeout(done, 100)) } assert.fail(`${what}: ${JSON.stringify(last)}`) }
const tags = page => page.locator('.fi-row').evaluateAll(rows => rows.map(one => [...one.querySelectorAll('.ui-tag')].map(tag => tag.textContent).join(' + ')))
const shows = (page, want) => until(async () => { const now = await tags(page); return JSON.stringify(now) === JSON.stringify(want) || now }, `the lines should say ${JSON.stringify(want)}`)
const find = async (page, customer) => {
  if (await page.locator('.job-head').getByRole('button', { name: 'Back' }).isVisible().catch(() => false)) await page.locator('.job-head').getByRole('button', { name: 'Back' }).click()
  const summary = page.locator('.job-summary', { hasText: customer })
  for (let i = 0; i < 4 && !await summary.isVisible(); i++) {
    await page.locator('.schedule-card', { hasText: customer }).first().click()
    await summary.waitFor({ timeout: 2500 }).catch(() => {})
  }
  await summary.waitFor()
  await page.getByRole('tab', { name: 'Money' }).click()
  await page.locator('.fi-row').first().waitFor()
}
const dialog = page => page.getByRole('dialog', { name: 'Take payment' })
const take = async page => { await page.locator('.job-money').getByRole('button', { name: 'Take payment' }).click(); await dialog(page).getByRole('button', { name: 'Zelle' }).click(); return dialog(page) }
const saveIt = async page => { await dialog(page).getByRole('button', { name: 'Save payment' }).click(); await dialog(page).waitFor({ state: 'detached' }) }
const box = (page, label) => dialog(page).getByRole('checkbox', { name: label })
const amount = page => dialog(page).getByLabel('Payment amount')
const giveBack = async (page, at, kind) => {
  await page.locator('.payment-entry').nth(at).getByRole('button', { name: 'Void' }).click()
  const form = page.locator('form', { hasText: 'Void payment?' })
  await form.getByLabel('What happened?').selectOption(kind)
  await form.getByLabel('Reason').fill('Invented reason')
  await form.getByRole('button', { name: 'Void payment' }).click()
  await form.waitFor({ state: 'detached' })
}

try {
  const phone = await open(390, 844)
  await find(phone, 'Nora Whitfield')
  await shows(phone, ['', ''])
  await fits(phone)
  // Ticked: the part is paid, the labor is not.
  await take(phone)
  await box(phone, /Drain pump/).check()
  assert.equal(await amount(phone).inputValue(), '165.00')
  await box(phone, /Drain pump/).evaluate(node => node.scrollIntoView({ block: 'center' }))
  await shot(phone, '1-take-payment')
  await saveIt(phone)
  await shows(phone, ['Paid', ''])
  assert.deepEqual(Object.values((await kept('P-1')).lines), [[{ id: 'item-0', label: 'Drain pump', cents: 16500 }]])
  await phone.locator('.payment-entry').getByText('For Drain pump').waitFor()
  await fits(phone)
  await phone.locator('.fi-items').evaluate(node => node.scrollIntoView({ block: 'start' }))
  await phone.evaluate(() => scrollBy(0, -170))
  await shot(phone, '2-part-paid-for')
  // The paid line cannot be ticked again; a smaller amount for the ticked line is a part of it.
  await take(phone)
  assert.equal(await box(phone, /Drain pump/).isDisabled(), true)
  await box(phone, /Labor/).check()
  assert.equal(await amount(phone).inputValue(), '175.00')
  await amount(phone).fill('100')
  assert.equal(await box(phone, /Labor/).isChecked(), true)
  await dialog(phone).getByText('$100.00 of $175.00').waitFor()
  await saveIt(phone)
  await shows(phone, ['Paid', 'Part paid $100.00'])
  await phone.locator('.fi-items').evaluate(node => node.scrollIntoView({ block: 'start' }))
  await phone.evaluate(() => scrollBy(0, -170))
  await shot(phone, '3-partly-paid')
  // The price of a paid line goes up: it is not paid in full any more. And back.
  await lab.price('P-1', [['Drain pump', 18000], ['Labor', 17500]])
  await phone.reload()
  await phone.goto(`${origin}/`)
  await find(phone, 'Nora Whitfield')
  await shows(phone, ['Part paid $165.00', 'Part paid $100.00'])
  await lab.price('P-1', [['Drain pump', 16500], ['Labor', 17500]])
  await phone.reload()
  await find(phone, 'Nora Whitfield')
  await take(phone)
  await dialog(phone).getByRole('button', { name: 'All that is left, $75.00' }).click()
  await saveIt(phone)
  await shows(phone, ['Paid', 'Paid'])
  assert.equal((await row('P-1')).paid, true)
  await phone.locator('.money-due').evaluate(node => node.scrollIntoView({ block: 'start' }))
  await shot(phone, '4-all-paid')
  // Money for the part goes back, the labor stays paid.
  const sold = (await row('P-1')).payments.findIndex(one => one.amount === 165)
  await giveBack(phone, sold, 'returned')
  await shows(phone, ['Refund', 'Paid'])
  await phone.getByText('Zelle, refunded').waitFor()
  await phone.locator('.fi-items').evaluate(node => node.scrollIntoView({ block: 'start' }))
  await phone.evaluate(() => scrollBy(0, -170))
  await shot(phone, '5-refund')
  // Paid once more: the refund is history.
  await take(phone)
  await amount(phone).fill('165')
  assert.equal(await box(phone, /Drain pump/).isChecked(), true)
  await saveIt(phone)
  await shows(phone, ['Paid', 'Paid'])

  // One payment for everything, given back, and the labor taken again.
  await find(phone, 'Caleb Ostrander')
  await take(phone)
  await amount(phone).fill('255')
  assert.deepEqual([await box(phone, /Heating/).isChecked(), await box(phone, /Labor/).isChecked()], [true, true])
  await saveIt(phone)
  await shows(phone, ['Paid', 'Paid'])
  await giveBack(phone, 0, 'returned')
  await shows(phone, ['Refund', 'Refund'])
  await take(phone)
  await box(phone, /Labor/).check()
  await saveIt(phone)
  await shows(phone, ['Refund', 'Paid'])
  // Voided as a wrong entry, or not sure: the mark simply goes away.
  for (const kind of ['entry_error', 'review']) {
    await find(phone, 'Imogen Tarrant')
    await take(phone)
    await amount(phone).fill('120')
    await saveIt(phone)
    await shows(phone, ['Paid', ''])
    await giveBack(phone, await phone.locator('.payment-entry').count() - 1, kind)
    await shows(phone, ['', ''])
  }
  assert.deepEqual((await phone.locator('.payment-entry > span').allInnerTexts()).map(text => text.split('\n')[0]), ['Zelle, voided', 'Zelle, voided'])

  // An amount that fits no line: nothing is marked, and it can be said later.
  await take(phone)
  await amount(phone).fill('50')
  await dialog(phone).getByText('Tick what this money is for').waitFor()
  await saveIt(phone)
  await shows(phone, ['', ''])
  // The server does not answer at the moment of saving: the payment is there, the reason is shown.
  answerLines = 'broken'
  await take(phone)
  await box(phone, /Door hinge kit/).check()
  await saveIt(phone)
  await phone.getByText('The payment is saved, but not what it was for.').waitFor()
  await shows(phone, ['', ''])
  answerLines = null
  assert.equal((await row('P-3')).payments.filter(one => one.status === 'succeeded').length, 2)

  // An order paid in part before these marks existed.
  await find(phone, 'Desmond Achterberg')
  await shows(phone, ['', ''])
  await phone.locator('.payment-entry').getByRole('button', { name: 'Choose what it was for' }).click()
  const choose = phone.getByRole('dialog', { name: 'What was this payment for?' })
  await choose.getByRole('checkbox', { name: /Labor/ }).check()
  await choose.getByText('$80.00 of $150.00').waitFor()
  await choose.getByRole('checkbox', { name: /Labor/ }).uncheck()
  await choose.getByRole('checkbox', { name: /Water valve/ }).check()
  await fits(phone)
  await shot(phone, '6-choose-later')
  const before = await row('P-4')
  await choose.getByRole('button', { name: 'Save' }).click()
  await shows(phone, ['Paid', ''])
  assert.deepEqual(await row('P-4'), before, 'only the marks changed')

  // Discount and tax are inside the price of the line.
  await find(phone, 'Owen Lindqvist')
  await take(phone)
  await box(phone, /Labor/).check()
  assert.equal(await amount(phone).inputValue(), '139.10')
  await saveIt(phone)
  await shows(phone, ['', 'Paid'])
  // An old order with only a total: its one amount.
  await find(phone, 'Greta Solheim')
  await take(phone)
  await amount(phone).fill('100')
  await saveIt(phone)
  await shows(phone, ['Part paid $100.00', ''])
  await phone.context().close()

  // Agreed for today, from the client's signature, belongs to the lines ticked there.
  const link = (await lab.api('POST', 'jobs/P-5/approval', { diagnosis: 'The control board is burned out.', first: ['item-0'] }, lab.token)).data.open.url.split('#')[1]
  const { version } = (await lab.api('GET', `public/approval/${link}`)).data.approval
  assert.equal((await lab.api('POST', `public/approval/${link}/sign`, { version, name: 'Leila Haddad', signature })).data.approval.status, 'signed')
  // The same through Tap to Pay in the phone app.
  const app = await open(390, 844, true)
  await find(app, 'Leila Haddad')
  await app.locator('.job-money').getByRole('button', { name: 'Take payment' }).click()
  await dialog(app).getByRole('button', { name: 'Agreed for today, $210.00' }).click()
  assert.deepEqual([await box(app, /Control board/).isChecked(), await box(app, /Labor/).isChecked()], [true, false])
  await dialog(app).getByRole('button', { name: 'Tap to Pay' }).last().click()
  await shows(app, ['Paid', ''])
  assert.deepEqual(Object.values((await kept('P-5')).lines), [[{ id: 'item-0', label: 'Control board', cents: 21000 }]])
  await app.context().close()

  const small = await open(320, 640)
  await find(small, 'Leila Haddad')
  await shows(small, ['Paid', ''])
  await fits(small)
  await small.context().close()
  const computer = await open(1440, 900)
  await find(computer, 'Caleb Ostrander')
  await shows(computer, ['Refund', 'Paid'])
  await fits(computer)
  await shot(computer, '7-computer')
  await computer.context().close()

  // An older server: only what is certain without it, and payments work as before.
  answerLines = 'old'
  const older = await open(390, 844)
  await find(older, 'Leila Haddad')
  await shows(older, ['', ''])
  assert.equal(await older.locator('.payment-for').count(), 0)
  await find(older, 'Nora Whitfield')
  await shows(older, ['Paid', 'Paid'])
  await older.context().close()

  assert.deepEqual(problems, [])
  assert.deepEqual(lab.blocked, [])
  console.log('ok', name)
} catch (error) {
  for (const [number, page] of browser.contexts().flatMap(context => context.pages()).entries()) await page.screenshot({ path: join(out, `failed-${number}.png`) }).catch(() => {})
  console.error('Page errors:', problems, 'Phone app:', asked.slice(-120).join('\n'))
  for (const page of browser.contexts().flatMap(context => context.pages())) console.error('Money tab:', await page.locator('.job-money').innerText().catch(() => 'closed'))
  throw error
} finally {
  await browser.close()
  server.close()
  await lab.close()
}
