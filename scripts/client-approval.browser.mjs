// Walks the signature in a real browser on the files that would be released: the live site bundle after approval-web-patch.mjs, the page
// in public/sign and the real Worker on an in-memory database. All people and prices are invented and nothing leaves this computer.
// LIVE_SITE=<copy of branch main> node scripts/client-approval.browser.mjs   Pictures: artifacts/client-approval
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { createLab } from './fixtures/approval-lab.mjs'

const live = resolve(process.env.LIVE_SITE || 'artifacts/live-site'), out = resolve('artifacts/client-approval'), site = mkdtempSync(join(tmpdir(), 'approval-site-'))
mkdirSync(out, { recursive: true })
for (const name of ['assets', 'booking-brand', 'favicon.png', 'favicon-32x32.png']) cpSync(join(live, name), join(site, name), { recursive: true })
cpSync('public/sign', join(site, 'sign'), { recursive: true })
const index = readFileSync(join(live, 'index.html'), 'utf8')
const script = index.match(/src="\/(assets\/index-[^"]+\.js)"/)[1], style = index.match(/href="\/(assets\/index-[^"]+\.css)"/)[1]
execFileSync(process.execPath, ['scripts/approval-web-patch.mjs', join(live, script), join(live, style), join(site, 'assets/new.js'), join(site, 'assets/new.css')], { stdio: 'inherit' })
writeFileSync(join(site, 'index.html'), index.replace(script, 'assets/new.js').replace(style, 'assets/new.css'))

const port = 5191, origin = `http://127.0.0.1:${port}`, api = 'https://alex-crm-api.alexeasyrepair.workers.dev'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url, origin).pathname)
  try {
    const file = join(site, path.endsWith('/') ? `${path}index.html` : path)
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(readFileSync(file))
  } catch { response.writeHead(404).end() }
}).listen(port, '127.0.0.1')

const lab = await createLab()
await lab.addJob('W-1', [['Drain pump', 16500], ['Labor', 17500]])
await lab.addJob('W-2', [['Heating element', 9500], ['Labor', 16000]], { customer: 'Caleb Ostrander' })
const browser = await chromium.launch()
const problems = []
async function openPage(width = 390, height = 844) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 600, hasTouch: width < 600, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US' })
  await context.route(url => url.origin !== origin, async route => {
    const request = route.request()
    if (!request.url().startsWith(`${api}/`)) return route.abort()
    const answer = await lab.handle(new Request(request.url(), { method: request.method(), headers: request.headers(), body: ['GET', 'HEAD', 'OPTIONS'].includes(request.method()) ? undefined : request.postData() }))
    await route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) })
    await lab.settle()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => problems.push(error.message))
  return page
}
const shot = async (page, name, options = {}) => { await page.waitForTimeout(350); await page.screenshot({ path: join(out, `${name}.png`), ...options }) }
const fits = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways')
async function draw(page) {
  const pad = page.locator('.pad')
  await pad.scrollIntoViewIfNeeded()
  const box = await pad.boundingBox(), at = ([x, y]) => [box.x + box.width * x, box.y + box.height * y]
  const curve = points => points.flatMap((point, i) => i ? Array.from({ length: 8 }, (_, k) => { const p = points[i - 1], t = (k + 1) / 8, e = t * t * (3 - 2 * t); return [p[0] + (point[0] - p[0]) * t, p[1] + (point[1] - p[1]) * e] }) : [point])
  for (const stroke of [[[.1, .72], [.17, .22], [.24, .74], [.31, .2], [.35, .6]], [[.38, .62], [.42, .5], [.46, .64], [.5, .5], [.53, .64], [.58, .48], [.62, .64], [.68, .5], [.74, .62], [.9, .46]]]) {
    const points = curve(stroke)
    await page.mouse.move(...at(points[0])); await page.mouse.down()
    for (const point of points.slice(1)) await page.mouse.move(...at(point))
    await page.mouse.up()
  }
}

try {
  const staff = await openPage()
  const user = (await lab.api('GET', 'auth/me', undefined, lab.token)).data
  await staff.addInitScript(auth => localStorage.setItem('alex-crm-auth', auth), JSON.stringify({ token: lab.token, user }))
  await staff.goto(`${origin}/`)
  await staff.getByText('Nora Whitfield').first().click()
  await staff.getByRole('tab', { name: 'Money' }).click()
  const ask = staff.getByRole('button', { name: 'Get the signature by text' })
  await ask.waitFor()
  await fits(staff)
  await ask.evaluate(node => node.scrollIntoView({ block: 'center' }))
  await shot(staff, '1-order')

  await staff.getByRole('button', { name: /^Take payment/ }).last().click()
  await staff.getByText('No client signature for this price yet.').waitFor()
  await shot(staff, '2-reminder-at-payment')
  await staff.getByRole('button', { name: 'Get signature' }).click()
  const sheet = staff.getByRole('dialog', { name: 'Client signature' })
  await sheet.getByRole('button', { name: 'Text the client' }).click()
  await sheet.getByText('Write what you found').waitFor()
  await sheet.getByLabel('What you found').fill('The drain pump is worn out and no longer runs, so water stays in the drum. The hoses and the door seal are in good condition.')
  await shot(staff, '3-diagnosis')
  await sheet.getByRole('button', { name: 'Text the client' }).click()
  const message = await sheet.getByLabel('Message').inputValue()
  assert.match(message, /^Nora, this is Alex Appliance Repair\. .*sign here:\nhttps:\/\/aleksappliancerepair\.com\/sign\/#[a-z0-9]{24}$/s)
  assert.ok((await sheet.getByRole('link', { name: 'Open in texts' }).getAttribute('href')).startsWith('sms:3175550142?body=Nora%2C'))
  await shot(staff, '4-text')
  await sheet.getByRole('button', { name: 'Close' }).click()
  await staff.getByText('Waiting for the client to sign').waitFor()

  const link = message.split('\n').at(-1).replace('https://aleksappliancerepair.com', origin)
  const client = await openPage()
  await client.goto(link)
  await client.getByRole('heading', { name: 'Please review and sign' }).waitFor()
  await fits(client)
  const go = client.getByRole('button', { name: 'Sign and approve' })
  await go.click()
  await client.getByText('Please sign in the box above.').waitFor()
  await draw(client)
  await client.getByRole('button', { name: 'Clear' }).click()
  await go.click()
  await client.getByText('Please sign in the box above.').waitFor()
  // The price changes while the client is reading: nothing is signed until they see the new one.
  await lab.price('W-1', [['Drain pump', 16500], ['Labor', 19500]])
  await draw(client)
  await go.click()
  await client.getByText('The repair or its price was just updated.').waitFor()
  await client.getByText('$360.00').first().waitFor()
  await lab.price('W-1', [['Drain pump', 16500], ['Labor', 17500]])
  await client.reload()
  await go.waitFor()
  await draw(client)
  await client.evaluate(() => scrollTo(0, 0))
  await shot(client, '5-client-page', { fullPage: true })
  await go.click()
  await client.getByRole('heading', { name: 'Signed, thank you' }).waitFor()
  await fits(client)
  await shot(client, '6-client-signed', { fullPage: true })

  // The order shows the signature by itself, without a reload.
  const signed = staff.locator('.client-approval .ui-disclosure')
  await signed.waitFor({ timeout: 15_000 })
  await signed.locator('summary').click()
  await staff.getByText('Nora Whitfield').last().waitFor()
  await staff.locator('.client-approval').evaluate(node => node.scrollIntoView({ block: 'start' }))
  await staff.evaluate(() => scrollBy(0, -90))
  await shot(staff, '7-signature-in-order')
  await staff.getByRole('button', { name: /^Take payment/ }).last().click()
  await staff.getByRole('group', { name: 'Payment method' }).waitFor()
  assert.equal(await staff.getByText('No client signature for this price yet.').count(), 0)
  await staff.getByRole('button', { name: 'Cancel' }).click()

  await lab.price('W-1', [['Drain pump', 16500], ['Labor', 17500], ['Drain hose', 4500]])
  await staff.reload()
  await staff.getByText('Nora Whitfield').first().click()
  await staff.getByRole('tab', { name: 'Money' }).click()
  await staff.getByText('The repair or its price changed after the client signed.').waitFor()
  await staff.locator('.client-approval').evaluate(node => node.scrollIntoView({ block: 'center' }))
  await shot(staff, '8-price-changed-later')
  // Also from the menu of the order.
  await staff.getByRole('button', { name: 'More actions' }).click()
  await staff.getByRole('button', { name: 'Client signature' }).click()
  await staff.getByRole('dialog', { name: 'Client signature' }).getByText('$385.00').waitFor()

  const other = (await lab.api('POST', 'jobs/W-2/approval', { diagnosis: 'The heating element is open. The dryer turns, but there is no heat.' }, lab.token)).data.open.url.replace('https://aleksappliancerepair.com', origin)
  for (const [width, height, name] of [[320, 640, '9-client-small-phone'], [1280, 900, '10-client-computer']]) {
    const page = await openPage(width, height)
    await page.goto(other)
    await page.getByRole('heading', { name: 'Please review and sign' }).waitFor()
    await fits(page)
    await shot(page, name, { fullPage: true })
  }
  const desk = await openPage(1280, 900)
  await desk.addInitScript(auth => localStorage.setItem('alex-crm-auth', auth), JSON.stringify({ token: lab.token, user }))
  await desk.goto(`${origin}/`)
  await desk.getByText('Nora Whitfield').first().click()
  await desk.getByRole('tab', { name: 'Money' }).click()
  await desk.locator('.client-approval').waitFor()
  await fits(desk)
  await shot(desk, '11-order-computer')
  const wrong = await openPage()
  await wrong.goto(`${origin}/sign/#${'x'.repeat(24)}`)
  await wrong.getByRole('heading', { name: 'Link not found' }).waitFor()

  assert.deepEqual(problems, [])
  assert.deepEqual(lab.blocked, [], 'the server asked for nothing outside')
  console.log('Client signature walk passed. Pictures:', out)
} catch (error) {
  for (const [number, page] of browser.contexts().flatMap(context => context.pages()).entries()) await page.screenshot({ path: join(out, `failure-${number}.png`) }).catch(() => undefined)
  console.error('Page errors:', problems)
  throw error
} finally {
  await browser.close()
  server.close()
  await lab.close()
  rmSync(site, { recursive: true, force: true })
}
