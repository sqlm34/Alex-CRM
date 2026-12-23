// Walks the whole flow in a real browser: Create Invoice, send, client signs and
// pays, staff see the payment. The Worker is real; the database is in memory and
// Stripe is synthetic, including a plain stand-in for its card form.
//   CHROMIUM_PATH=/path/to/chromium node scripts/online-invoice-browser.mjs
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'vite'
import { chromium } from '@playwright/test'
import { createLab } from './fixtures/online-invoice-lab.mjs'

const port = 5190
const origin = `http://127.0.0.1:${port}`
const out = path.resolve('artifacts/online-invoice')
const site = path.resolve('artifacts/online-invoice-site')
await mkdir(out, { recursive: true })

process.env.VITE_API_URL = origin
await build({ logLevel: 'error', build: { outDir: site, emptyOutDir: true } })
const lab = await createLab()
const local = (link) => link.replace('https://aleksappliancerepair.com', origin)
await lab.addJob('job-preview')

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' }
const server = createServer(async (request, response) => {
  const url = new URL(request.url, origin)
  try {
    if (url.pathname.startsWith('/api/')) {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const answer = await lab.handle(new Request(url, {
        method: request.method, headers: request.headers, body: ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.concat(chunks),
      }))
      response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()))
      await lab.settle()
      return
    }
    const name = url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname
    const file = path.join(site, path.normalize(name))
    const body = await readFile(file).catch(() => readFile(path.join(site, 'index.html')))
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/html' }).end(body)
  } catch (error) {
    console.error(url.pathname, error.message)
    response.writeHead(500).end()
  }
}).listen(port, '127.0.0.1')

const cardForm = `window.Stripe = key => ({
  elements: options => { window.stripeOptions = options; return {
    submit: async () => document.querySelector('#stand-in-number').value ? {} : { error: { message: 'Your card number is incomplete.' } },
    create: () => { const ready = []; return {
      on: (event, handler) => event === 'ready' && ready.push(handler),
      mount: box => { box.innerHTML = '<style>.si{display:grid;gap:12px}.si label{margin:0;font-size:14px;font-weight:500}.si input{margin-top:5px}.si div{display:grid;grid-template-columns:1fr 1fr;gap:12px}</style><div class="si" style="grid-template-columns:1fr"><label>Card number<input id="stand-in-number" inputmode="numeric" placeholder="1234 1234 1234 1234"></label><div><label>Expiration date<input placeholder="MM / YY"></label><label>Security code<input placeholder="CVC"></label></div><label>ZIP code<input placeholder="12345"></label></div>'; ready.forEach(f => setTimeout(f)) },
    } },
  } },
  confirmPayment: async ({ clientSecret }) => (await fetch('/__stripe/confirm', { method: 'POST', body: JSON.stringify({ clientSecret, number: document.querySelector('#stand-in-number').value }) })).json(),
})`

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] })
const problems = []
async function openPage(width = 390, height = 844) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 600, hasTouch: width < 600, timezoneId: 'America/Indiana/Indianapolis', permissions: ['clipboard-read', 'clipboard-write'] })
  await context.route((url) => url.origin !== origin, (route) => (
    route.request().url() === 'https://js.stripe.com/endive/stripe.js'
      ? route.fulfill({ contentType: 'text/javascript', body: cardForm })
      : route.abort()))
  await context.route('**/__stripe/confirm', async (route) => {
    const { clientSecret, number } = JSON.parse(route.request().postData())
    const result = lab.stripe.confirm(clientSecret, number.replace(/\D/g, '').endsWith('0002') ? 'requires_payment_method' : 'succeeded')
    await route.fulfill({ json: result })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (error) => { if (page.url().startsWith(origin)) problems.push(error.message) })
  return page
}
const noSideScroll = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways')
const shot = (page, name, options = {}) => page.screenshot({ path: path.join(out, `${name}.png`), ...options })

async function sign(page) {
  const pad = page.locator('.pay-signature')
  await pad.scrollIntoViewIfNeeded()
  const box = await pad.boundingBox()
  const at = (x, y) => [box.x + box.width * x, box.y + box.height * y]
  const strokes = [
    [[0.12, 0.62], [0.17, 0.25], [0.21, 0.2], [0.2, 0.55], [0.15, 0.78], [0.12, 0.7], [0.24, 0.55], [0.3, 0.5], [0.33, 0.62], [0.38, 0.5], [0.42, 0.62], [0.47, 0.5]],
    [[0.62, 0.25], [0.55, 0.3], [0.58, 0.45], [0.64, 0.55], [0.58, 0.7], [0.53, 0.64], [0.68, 0.55], [0.73, 0.6], [0.78, 0.5], [0.88, 0.56]],
  ]
  for (const stroke of strokes) {
    await page.mouse.move(...at(...stroke[0]))
    await page.mouse.down()
    for (const point of stroke.slice(1)) await page.mouse.move(...at(...point), { steps: 6 })
    await page.mouse.up()
  }
}

try {
  const staff = await openPage()
  await staff.addInitScript((auth) => { if (location.protocol === 'http:') localStorage.setItem('alex-crm-auth', auth) }, JSON.stringify({
    token: lab.token, user: (await lab.api('GET', 'auth/me', undefined, lab.token)).data,
  }))
  await staff.goto(`${origin}/`)
  await staff.getByText('Jordan Sample').first().click()
  await staff.getByRole('button', { name: 'Finance', exact: true }).click()
  const create = staff.getByRole('button', { name: 'Create Invoice' })
  await create.waitFor()
  await staff.waitForTimeout(600)
  await create.scrollIntoViewIfNeeded()
  await shot(staff, '1-job-create-invoice')

  await create.click()
  const invoice = staff.getByRole('dialog', { name: /Invoice #/ })
  await invoice.getByRole('button', { name: 'Send invoice' }).waitFor()
  await invoice.getByLabel('Due on').fill('2027-01-06')
  await invoice.getByText('Jan 6, 2027').waitFor()
  await noSideScroll(staff)
  await staff.waitForTimeout(300)
  await shot(staff, '2-invoice-screen')

  await invoice.getByRole('button', { name: 'Send invoice' }).click()
  const sheet = staff.getByRole('dialog', { name: 'Send invoice' })
  await sheet.waitFor()
  await staff.waitForTimeout(200)
  await shot(staff, '3-send-options')
  await sheet.getByRole('button', { name: /Send email/ }).click()
  await staff.getByText('Invoice sent to client@example.invalid.').waitFor()
  const link = local(lab.emails.at(-1).html.match(/href="([^"]+)"/)[1])

  const mail = await openPage(390, 560)
  await mail.setContent(`<meta name="viewport" content="width=device-width"><body style="font:16px/1.5 system-ui;padding:16px;margin:0">${lab.emails.at(-1).html}</body>`)
  await shot(mail, '4-client-email')

  const client = await openPage()
  await client.goto(link)
  const payButton = client.getByRole('button', { name: 'Pay $445.00' })
  await payButton.waitFor()
  await client.waitForFunction(() => !document.querySelector('.pay-button').disabled)
  assert.deepEqual(await client.evaluate(() => [window.stripeOptions.amount, window.stripeOptions.allowedPaymentMethodTypes]), [44500, ['card']])
  await noSideScroll(client)
  await payButton.click()
  await client.getByText('Please sign in the box above.').waitFor()
  await sign(client)
  await payButton.click()
  await client.getByText('Your card number is incomplete.').waitFor()
  await client.locator('#stand-in-number').fill('4000 0000 0000 0002')
  await payButton.click()
  await client.getByText('Your card was declined.').waitFor()
  assert.equal((await lab.job('job-preview')).payments.length, 0)
  await client.locator('#stand-in-number').fill('')
  await client.evaluate(() => { document.activeElement.blur(); document.querySelector('.pay-error').textContent = '' })
  await shot(client, '5-client-page', { fullPage: true })
  await client.locator('#stand-in-number').fill('4242 4242 4242 4242')
  await payButton.click()
  await client.getByRole('heading', { name: 'Paid $445.00' }).waitFor()
  await shot(client, '6-client-paid', { fullPage: true })
  await client.reload()
  await client.getByRole('heading', { name: 'Paid $445.00' }).waitFor()

  await staff.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await staff.locator('.invoice-screen .online-link.paid').waitFor()
  await staff.locator('.invoice-payments').getByText('Card online').waitFor()
  await staff.locator('.online-link-signature').scrollIntoViewIfNeeded()
  await staff.waitForTimeout(300)
  await shot(staff, '7-invoice-paid')
  await staff.getByRole('button', { name: 'Back to the job' }).click()
  await staff.getByRole('button', { name: /Open invoice #/ }).waitFor()
  await staff.waitForTimeout(300)
  await shot(staff, '8-job-paid')

  // Deposit on a small phone and a desktop.
  await lab.addJob('job-deposit', { customer: 'Taylor Example' })
  const deposit = (await lab.api('POST', 'jobs/job-deposit/payment-link', { amountCents: 19500 }, lab.token)).data.link
  for (const [width, height, name] of [[320, 640, '9-deposit-small-phone'], [1280, 900, '10-deposit-desktop']]) {
    const page = await openPage(width, height)
    await page.goto(local(deposit.url))
    await page.getByRole('button', { name: 'Pay $195.00' }).waitFor()
    await page.waitForFunction(() => !document.querySelector('.pay-button').disabled)
    await noSideScroll(page)
    await shot(page, name, { fullPage: true })
  }
  const missing = await openPage()
  await missing.goto(`${origin}/pay/#${'x'.repeat(24)}`)
  await missing.getByRole('heading', { name: 'Invoice not found' }).waitFor()

  // The PDF a paid client receives on request, with the signature.
  await lab.api('POST', 'jobs/job-preview/invoice/email', {}, lab.token)
  const { writeFile } = await import('node:fs/promises')
  await writeFile(path.join(out, 'invoice-signed.pdf'), Buffer.from(lab.emails.at(-1).attachments[0].content, 'base64'))

  assert.deepEqual(problems, [])
  console.log('Online invoice browser walk passed. Pictures:', out)
} catch (error) {
  for (const [index, page] of browser.contexts().flatMap((context) => context.pages()).entries()) await shot(page, `failure-${index}`).catch(() => undefined)
  throw error
} finally {
  await browser.close()
  server.close()
  await lab.close()
  await rm(site, { recursive: true, force: true })
}
