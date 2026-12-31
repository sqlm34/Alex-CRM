// Opens the Invoice window of a site folder in a real browser, with the real Worker on an in-memory database, and checks that nothing in it stands on something else.
// Every person and price is invented and nothing leaves this computer; the mail service is imitated.
// SITE=<folder> APPROVAL_WORKER=<bundle> [EXPECT_BROKEN=1] node scripts/invoice.browser.mjs [name]   Pictures: artifacts/invoice/<name>
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { createLab } from './fixtures/approval-lab.mjs'
import { addInvoiceJobs, cases, customer } from './fixtures/invoice-cases.mjs'

const name = process.argv[2] || 'walk', site = resolve(process.env.SITE), out = resolve('artifacts/invoice', name), broken = Boolean(process.env.EXPECT_BROKEN)
mkdirSync(out, { recursive: true })
const api = 'https://alex-crm-api.alexeasyrepair.workers.dev'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url, 'http://localhost').pathname)
  try { response.writeHead(200, { 'Content-Type': types[extname(path)] || 'text/html' }).end(readFileSync(join(site, path === '/' ? 'index.html' : path))) } catch { response.writeHead(404).end() }
})
await new Promise(done => server.listen(0, '127.0.0.1', done))
const origin = `http://127.0.0.1:${server.address().port}`

const lab = await createLab({ RESEND_API_KEY: 'invented', INVOICE_FROM_EMAIL: 'Lab <lab@example.invalid>' }), mails = [], inner = globalThis.fetch
await addInvoiceJobs(lab)
globalThis.fetch = async (input, init) => String(input) === 'https://api.resend.com/emails' ? (mails.push(JSON.parse(init.body)), Response.json({ id: 'invented' })) : inner(input, init)
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL }), problems = []

async function open(width, height) {
  const touch = width < 900
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width < 600 ? 2 : 1, isMobile: touch, hasTouch: touch, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US', reducedMotion: 'reduce' })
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
  await page.addInitScript(auth => localStorage.setItem('alex-crm-auth', auth), JSON.stringify({ token: lab.token, user: (await lab.api('GET', 'auth/me', undefined, lab.token)).data }))
  await page.goto(`${origin}/`)
  await page.locator('.schedule-card').first().waitFor()
  return page
}
async function openInvoice(page, one) {
  await page.locator('.schedule-card', { hasText: customer(one) }).locator('.schedule-card-open').first().evaluate(node => node.click()) // a low screen hides the card between the bars
  await page.locator('.job-head').getByText(customer(one)).or(page.locator('.job-summary').getByText(customer(one))).first().waitFor()
  await page.getByRole('tab', { name: 'Money' }).evaluate(node => node.click())
  await page.getByRole('button', { name: 'Invoice', exact: true }).and(page.locator(':enabled')).first().evaluate(node => node.click())
  await page.locator('.invoice-sheet').waitFor()
  await page.waitForTimeout(250)
}
/** Texts that stand on other texts, blocks that stand on the next block, and anything that sticks out of the window. */
const faults = page => page.locator('.invoice-sheet').evaluate(sheet => {
  const found = [], walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT), texts = []
  while (walker.nextNode()) {
    const range = document.createRange(); range.selectNodeContents(walker.currentNode)
    const text = walker.currentNode.data.trim()
    if (text) texts.push({ text: text.slice(0, 40), boxes: [...range.getClientRects()].filter(box => box.width) })
  }
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3
  texts.forEach((a, i) => texts.slice(i + 1).forEach(b => { if (a.boxes.some(x => b.boxes.some(y => hit(x, y)))) found.push(`"${a.text}" over "${b.text}"`) }))
  const parts = [...sheet.children].filter(part => part.getClientRects().length)
  const low = part => Math.max(...[part, ...part.querySelectorAll('*')].map(one => one.getBoundingClientRect().bottom))
  parts.slice(1).forEach((part, i) => { if (low(parts[i]) > part.getBoundingClientRect().top + 1) found.push(`${parts[i].className} runs into ${part.className}`) })
  const box = sheet.getBoundingClientRect()
  for (const { text, boxes } of texts) if (boxes.some(one => one.right > box.right || one.left < box.left)) found.push(`outside the window: ${text}`)
  if (sheet.scrollWidth > sheet.clientWidth) found.push('scrolls sideways')
  return found
})
const shot = async (page, title) => { await page.waitForTimeout(250); await page.screenshot({ path: join(out, `${title}.png`) }) }
const sizes = [[320, 640], [360, 740], [384, 854], [412, 915], [640, 360], [820, 1180], [1000, 720], [1366, 768], [1920, 1080]]
const pictures = { 384: ['usual', 'long', 'empty'], 1366: ['usual', 'long'] }

try {
  await Promise.all(sizes.map(async ([width, height]) => {
    const report = {}
    for (const one of Object.keys(cases)) {
      const page = await open(width, height)
      await openInvoice(page, one)
      report[one] = await faults(page)
      assert.ok(await page.getByRole('button', { name: 'Email to client' }).isVisible())
      if (pictures[width]?.includes(one)) {
        await shot(page, `${width}-${one}`)
        if (one !== 'empty') { await page.locator('.invoice-sheet').evaluate(sheet => sheet.scrollTo(0, sheet.scrollHeight)); await shot(page, `${width}-${one}-end`) }
      }
      const reach = await page.locator('.invoice-thanks').evaluate(node => { node.scrollIntoView({ block: 'end' }); const a = node.getBoundingClientRect(), b = document.querySelector('.invoice-actions').getBoundingClientRect(); return a.bottom <= b.top + 1 })
      if (!reach) report[one].push('the end cannot be reached')
      await page.context().close()
    }
    if (broken) console.log(width, JSON.stringify(Object.fromEntries(Object.entries(report).map(([one, list]) => [one, list.slice(0, 3)]))))
    else { assert.deepEqual(Object.fromEntries(Object.entries(report).filter(([, list]) => list.length)), {}, `at ${width}`); console.log('ok at', width, Object.keys(report).length, 'invoices') }
    if (broken && width === 384) assert.ok(report.usual.length && report.empty.length, 'this check has to see the overlap that is on the phone')
  }))
  if (!broken) {
    // Both buttons still do their work.
    const page = await open(384, 854)
    page.on('dialog', dialog => dialog.accept())
    await openInvoice(page, 'usual')
    // The visit is today, so Due On and Date are the same day (it used to be the day before). Both only when the whole release is in the site files.
    if (process.env.EXPECT_DUE) {
      const day = title => page.locator('.invoice-meta-grid dl > div').filter({ has: page.locator('dt', { hasText: title }) }).locator('dd').innerText()
      assert.equal(await day('Due On'), await day(/^Date$/)); console.log('ok the due date', await day('Due On'))
    }
    await page.getByRole('button', { name: 'Email to client' }).click()
    for (let i = 0; i < 80 && !mails.length; i++) await page.waitForTimeout(100)
    assert.equal(mails.length, 1); assert.equal(mails[0].to, 'client@example.invalid'); assert.equal(mails[0].attachments[0].filename, 'invoice-usual.pdf')
    await page.getByRole('button', { name: /^(Create|Update) invoice$/ }).click()
    await page.getByText('Invoice created').first().waitFor()
    await page.locator('.invoice-preview-top').getByRole('button', { name: 'Close' }).click()
    assert.equal(await page.locator('.invoice-sheet').count(), 0)
    console.log('ok the buttons')
  }
  assert.deepEqual(problems, [])
} finally { await browser.close(); server.close(); await lab.close() }
