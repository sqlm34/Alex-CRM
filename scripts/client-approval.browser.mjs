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
import { createLab, signature } from './fixtures/approval-lab.mjs'

const live = resolve(process.env.LIVE_SITE || 'artifacts/live-site'), out = resolve('artifacts/client-approval'), site = mkdtempSync(join(tmpdir(), 'approval-site-'))
mkdirSync(out, { recursive: true })
for (const name of ['assets', 'booking-brand', 'favicon.png', 'favicon-32x32.png']) cpSync(join(live, name), join(site, name), { recursive: true })
cpSync('public/sign', join(site, 'sign'), { recursive: true })
const index = readFileSync(join(live, 'index.html'), 'utf8')
const script = index.match(/src="\/(assets\/index-[^"]+\.js)"/)[1], style = index.match(/href="\/(assets\/index-[^"]+\.css)"/)[1]
// Files that already hold the signature (live since Dec 30) are walked as they are.
const ready = readFileSync(join(live, script), 'utf8').includes('$cap=$approval')
if (ready) { cpSync(join(live, script), join(site, 'assets/new.js')); cpSync(join(live, style), join(site, 'assets/new.css')) }
else execFileSync(process.execPath, ['scripts/approval-web-patch.mjs', join(live, script), join(live, style), join(site, 'assets/new.js'), join(site, 'assets/new.css')], { stdio: 'inherit' })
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
await lab.addJob('W-3', [['Door hinge kit', 12000], ['Labor', 18000]], { customer: 'Imogen Tarrant' })
await lab.addJob('W-4', [['Water valve', 8000], ['Labor', 15000]], { customer: 'Desmond Achterberg' })
const order = async id => (await lab.db.query('select status, service_date::text as day, invoice::text as total, finance_items as items, payments from jobs where id = $1', [id])).rows[0]
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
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
  // The part is ticked for today, the labor is left for the end.
  assert.deepEqual([await sheet.getByRole('checkbox', { name: /Drain pump/ }).isChecked(), await sheet.getByRole('checkbox', { name: /Labor/ }).isChecked()], [true, false])
  const amounts = sheet.locator('.approval-work .plan')
  assert.deepEqual(await amounts.allInnerTexts().then(rows => rows.map(row => row.replace(/\s+/g, ' ').trim())), ['Due today, before the repair $165.00', 'Due when the repair is finished $175.00'])
  // Same day with the part in the van: everything is due today.
  await sheet.getByRole('checkbox', { name: /Labor/ }).check()
  assert.equal(await amounts.count(), 1)
  await sheet.getByRole('checkbox', { name: /Labor/ }).uncheck()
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
  // The parts money first: the button, the amount and the order all say $165.00.
  await staff.getByRole('button', { name: 'Take payment $165.00' }).click()
  const pay = staff.getByRole('dialog', { name: 'Take payment' })
  await pay.getByRole('button', { name: 'Zelle' }).click()
  assert.equal(await pay.getByText('No client signature for this price yet.').count(), 0)
  assert.equal(await pay.getByPlaceholder('Enter amount received').inputValue(), '', 'the amount is never filled in by itself')
  await pay.getByRole('button', { name: 'Agreed for today, $165.00' }).click()
  assert.equal(await pay.getByPlaceholder('Enter amount received').inputValue(), '165.00')
  await shot(staff, '7a-parts-money')
  await pay.getByRole('button', { name: 'Save payment' }).click()
  await staff.getByText('Order the part and choose the day of the repair.').waitFor()
  await staff.getByRole('button', { name: 'Repair day' }).waitFor()
  await staff.getByRole('button', { name: 'Take payment', exact: true }).last().waitFor()
  await staff.locator('.client-approval').evaluate(node => node.scrollIntoView({ block: 'start' }))
  await staff.evaluate(() => scrollBy(0, -90))
  await shot(staff, '7b-parts-paid')
  await client.reload()
  await client.getByText('Paid so far').waitFor()
  await shot(client, '7c-client-after-payment', { fullPage: true })

  // The part is ordered: the same order goes to another day and is scheduled again.
  await staff.getByRole('button', { name: 'Repair day' }).last().click()
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Indiana/Indianapolis' }).format(Date.now() + 4 * 86_400_000)
  await staff.locator('.schedule-modal input[type=date]').fill(day)
  await staff.locator('.schedule-modal').getByRole('button', { name: 'Save' }).click()
  await staff.getByRole('button', { name: 'Start job' }).waitFor()
  await staff.waitForTimeout(500)
  assert.deepEqual((({ status, day }) => [status, day])(await order('W-1')), ['scheduled', day])
  await shot(staff, '7d-repair-day')
  // On that day: the usual buttons and the rest of the money.
  await lab.db.query("update jobs set status = 'in_progress' where id = 'W-1'")
  await staff.reload()
  await staff.goto(`${origin}/`)
  const find = async (page, name) => {
    await page.getByText(name).first().click()
    await page.getByRole('tab', { name: 'Money' }).click()
  }
  await lab.db.query("update jobs set service_date = (now() at time zone 'America/Indiana/Indianapolis')::date where id = 'W-1'")
  await lab.db.query("update job_approvals set signed_at = signed_at - interval '4 days' where job_id = 'W-1'")
  await staff.reload()
  await find(staff, 'Nora Whitfield')
  await staff.getByText('When the repair is finished').first().waitFor()
  assert.deepEqual([await staff.getByRole('button', { name: 'Repair day' }).count(), await staff.getByRole('button', { name: 'Take payment $175.00' }).count(), await staff.getByRole('button', { name: 'Finish' }).count()], [0, 1, 1])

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
  // $165 is already paid: only the new hose is due today.
  assert.deepEqual((await sheet.locator('.approval-work .plan').allInnerTexts()).map(row => row.replace(/\s+/g, ' ').trim()), ['Already paid $165.00', 'Due today, before the repair $45.00', 'Due when the repair is finished $175.00'])
  await sheet.getByRole('button', { name: 'Close' }).click()

  // The client does not want the repair: only the service call stays, and its payment opens by itself.
  await staff.goto(`${origin}/`)
  await staff.reload()
  await find(staff, 'Imogen Tarrant')
  await staff.getByRole('button', { name: 'Client declined the repair' }).click()
  const no = staff.getByRole('dialog', { name: 'Client declined the repair' })
  await no.getByRole('button', { name: 'Leave only $89.00' }).waitFor()
  await shot(staff, '8a-declined')
  await no.getByRole('button', { name: 'Leave only $89.00' }).click()
  await pay.getByRole('button', { name: 'Zelle' }).click()
  await pay.getByRole('button', { name: 'All that is left, $89.00' }).click()
  await shot(staff, '8b-declined-payment')
  await pay.getByRole('button', { name: 'Save payment' }).click()
  await staff.getByText('Declined quote').waitFor()
  await staff.getByRole('button', { name: 'Finish job' }).waitFor()
  const refused = await order('W-3')
  assert.deepEqual([refused.total, refused.items.map(item => [item.label, item.pricingVersion]), refused.payments.map(entry => Number(entry.amount))], ['89.00', [['Service call', 'service-call-base-v1']], [89]])
  await staff.getByText('Declined quote').click()
  await staff.locator('.client-approval').evaluate(node => node.scrollIntoView({ block: 'center' }))
  await shot(staff, '8c-declined-order')
  // The client calls later: the quote comes back beside the paid visit.
  await staff.getByRole('button', { name: 'The client agreed later: put it back' }).click()
  await staff.getByRole('button', { name: 'Get the signature by text' }).waitFor()
  await staff.waitForTimeout(500)
  assert.deepEqual((await order('W-3')).items.map(item => [item.label, item.lineTotalCents]), [['Service call', 8900], ['Door hinge kit', 12000], ['Labor', 18000]])
  assert.equal(await staff.getByRole('button', { name: 'Client declined the repair' }).count(), 0, 'not offered when money is already in')

  // The client changes their mind after paying for the part: the money goes back, the payment is voided, and the order reads right.
  const ask4 = (await lab.api('POST', 'jobs/W-4/approval', { diagnosis: 'The water valve does not open.', first: ['item-0'] }, lab.token)).data.open.url.split('#')[1]
  const shown4 = (await lab.api('GET', `public/approval/${ask4}`)).data.approval
  await lab.api('POST', `public/approval/${ask4}/sign`, { version: shown4.version, name: 'Desmond Achterberg', signature })
  const paid4 = await lab.api('POST', 'jobs/W-4/payments/offline', { amountCents: 8000, method: 'zelle', paymentDate: '2026-12-30', idempotencyKey: crypto.randomUUID() }, lab.token)
  assert.equal(paid4.status, 201, JSON.stringify(paid4.data))
  await staff.goto(`${origin}/`)
  await staff.reload()
  await find(staff, 'Desmond Achterberg')
  await staff.getByText('Order the part and choose the day of the repair.').waitFor()
  await staff.getByRole('button', { name: 'Void', exact: true }).click()
  await staff.getByLabel('What happened?').selectOption('returned')
  await staff.getByLabel('Reason').fill('Client changed their mind')
  await staff.getByRole('button', { name: 'Void payment' }).click()
  await staff.getByRole('button', { name: 'Take payment $80.00' }).waitFor()
  assert.equal(await staff.getByText('The repair or its price changed after the client signed.').count(), 0, 'the signature still stands')
  assert.equal(await staff.getByRole('button', { name: 'Repair day' }).count(), 0)
  await staff.locator('.client-approval').evaluate(node => node.scrollIntoView({ block: 'center' }))
  await shot(staff, '8d-voided')
  await client.goto('about:blank')
  await client.goto(`${origin}/sign/#${ask4}`)
  await client.getByRole('heading', { name: 'Signed, thank you' }).waitFor()
  assert.equal(await client.getByText('Paid so far').count(), 0)
  await staff.getByRole('button', { name: 'Client declined the repair' }).click()
  await no.getByRole('button', { name: 'Leave only $89.00' }).click()
  await pay.getByRole('button', { name: 'All that is left, $89.00' }).waitFor()
  await pay.getByRole('button', { name: 'Cancel' }).click()
  await staff.getByRole('button', { name: 'Take payment $89.00' }).waitFor()
  await staff.locator('.client-approval').evaluate(node => node.scrollIntoView({ block: 'center' }))
  await shot(staff, '8e-voided-then-declined')
  assert.equal((await order('W-4')).total, '89.00')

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
