// Walks the schedule in a real browser: the marked date has to be the day on the screen. All people are invented, nothing leaves this computer.
// SITE=<folder with index.html> [EXPECT_OLD=1] node scripts/schedule-day.browser.mjs   Pictures: artifacts/schedule-day
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'

const site = resolve(process.env.SITE), out = resolve('artifacts/schedule-day'), origin = 'http://127.0.0.1:5192'
mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' }
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url, origin).pathname)
  try { response.writeHead(200, { 'Content-Type': types[extname(path)] || 'text/html' }).end(readFileSync(join(site, path === '/' ? 'index.html' : path))) } catch { response.writeHead(404).end() }
}).listen(5192, '127.0.0.1')

const owner = { id: 'owner-test', email: 'owner@example.com', name: 'Owner', role: 'owner', approved: true }
// Today is Wednesday, Dec 30, 2026. One overdue visit, several on some days, none on others, two more weeks and a new month.
const days = ['2026-12-28', '2026-12-30', '2026-12-30', '2026-12-30', '2026-12-31', '2027-01-02', '2027-01-02', '2027-01-04', '2027-01-05', '2027-01-05', '2027-01-08', '2027-01-12', '2027-01-12', '2027-01-20']
const jobs = days.map((date, index) => ({ id: `test-${index}`, customer: `Sample client ${index}`, phone: '3175550123', address: '1 Sample St, Carmel, IN 46032', appliance: 'Washer', issue: 'Test',
  service_date: date, service_window: ['9:00 AM - 11:00 AM', '1:00 PM - 3:00 PM', '3:00 PM - 5:00 PM'][index % 3], status: 'scheduled', invoice: 0, paid: false, created_at: '2026-12-01T12:00:00Z',
  created_by_user_id: owner.id, finance_items: [], payments: [], model_photo_attachments: [], booking_source: 'website' }))
const blocks = [{ id: 'off-1', blocked_date: '2027-01-01', all_day: true, service_window: null, reason: 'Holiday' }]

const browser = await chromium.launch()
const problems = []
async function openSchedule(width, height) {
  const phone = width < 600
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Indiana/Indianapolis', locale: 'en-US' })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => problems.push(error.message))
  await page.clock.setFixedTime(new Date('2026-12-30T18:00:00Z'))
  await page.addInitScript(user => localStorage.setItem('alex-crm-auth', JSON.stringify({ token: 'test-only', user })), owner)
  await page.route(url => url.origin !== origin || url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname
    if (!path.startsWith('/api/')) return route.abort()
    const json = path === '/api/auth/me' ? owner : path === '/api/jobs' ? jobs : path === '/api/availability-blocks' ? blocks : /^\/api\/jobs\/test-\d+$/.test(path) ? jobs.find(job => path.endsWith(`/${job.id}`)) : []
    return route.fulfill({ json, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto(`${origin}/`)
  await page.locator('.schedule-card').nth(days.length - 1).waitFor()
  await page.waitForTimeout(500)
  return page
}
const marked = page => page.locator('.week-days [aria-pressed=true]').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label').replace(/, \d+ visits?.*/, '')).join('|'))
const month = page => page.locator('.week-head span').innerText()
const name = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
const button = (page, date) => page.locator(`.week-days button[aria-label^="${name(date)},"]`)
const shows = async (page, date, what) => {
  let last
  for (let i = 0; i < 40; i++) { last = await marked(page); if (last === name(date)) { await page.waitForTimeout(350); last = await marked(page); if (last === name(date)) return } await page.waitForTimeout(50) }
  assert.fail(`${what}: ${last} is marked, not ${name(date)}`)
}
const rowTop = (page, date) => page.locator(`[data-day="${date}"]`).evaluate(row => row.getBoundingClientRect().top - document.querySelector('.schedule-topbar').getBoundingClientRect().bottom)
const atTop = async (page, date) => {
  let gap
  for (let i = 0, still = 0; i < 60; i++) { gap = await rowTop(page, date); still = Math.abs(gap) <= 2 ? still + 1 : 0; if (still > 3) return; await page.waitForTimeout(50) }
  assert.fail(`${date} is ${gap} px from its place`)
}
const scrollTo = (page, date) => page.evaluate(([day]) => { const row = document.querySelector(`[data-day="${day}"]`); scrollBy({ top: row.getBoundingClientRect().top - document.querySelector('.schedule-topbar').getBoundingClientRect().bottom + 6, behavior: 'instant' }) }, [date])
// Every date that was marked while something was going on
const record = page => page.evaluate(() => {
  window.seen = []
  const strip = document.querySelector('.week-strip')
  const note = () => { const day = strip.querySelector('.week-days [aria-pressed=true]')?.getAttribute('aria-label').split(',')[1].trim(); if (day && window.seen.at(-1) !== day) window.seen.push(day) }
  window.watch?.disconnect(); window.watch = new MutationObserver(note); window.watch.observe(strip, { subtree: true, childList: true, attributes: true }); note()
})
const seen = page => page.evaluate(() => window.seen)

try {
  await Promise.all([[390, 844], [360, 740], [900, 800], [1280, 900], [1600, 1000]].map(async ([width, height]) => {
    const page = await openSchedule(width, height)
    await shows(page, '2026-12-30', 'opening'); await atTop(page, '2026-12-30')
    if (process.env.EXPECT_OLD) {
      await scrollTo(page, '2027-01-05'); await page.waitForTimeout(500)
      assert.equal(await marked(page), name('2026-12-30'), 'the old site is expected to keep the old date')
      console.log('the old site keeps the old date', width)
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300)
      await page.getByRole('button', { name: 'Next week' }).click(); await page.waitForTimeout(100); await page.getByRole('button', { name: 'Next week' }).click(); await page.waitForTimeout(900)
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(700)
      await button(page, '2027-01-11').click(); await button(page, '2027-01-12').click(); await button(page, '2027-01-14').click(); await page.waitForTimeout(1500)
      console.log('old site, two quick taps, px from place', width, await rowTop(page, '2027-01-14'))
      return
    }
    const barHeight = await page.locator('.schedule-topbar').evaluate(bar => bar.offsetHeight)
    // Day by day, down and back up, with a day off, an overdue day, a new week and a new month on the way
    const shown = [...new Set([...days, '2027-01-01'])].sort()
    for (const date of [...shown, ...shown.toReversed()]) { await scrollTo(page, date); await shows(page, date, `scrolling at ${width}`) }
    await scrollTo(page, '2027-01-05'); await shows(page, '2027-01-05', 'scrolling'); assert.equal(await month(page), 'January 2027')
    assert.equal(await page.locator('.schedule-topbar').evaluate(bar => bar.offsetHeight), barHeight, 'the top changed its height')
    await page.screenshot({ path: join(out, `${width}-scrolled.png`) })
    // The list stays where the person left it
    const stays = await page.evaluate(() => scrollY); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(700)
    assert.equal(await page.evaluate(() => scrollY), stays, 'the list moved by itself')
    // A real wheel, through several days: the dates only go forward
    await page.getByRole('button', { name: 'Today', exact: true }).click(); await shows(page, '2026-12-30', 'Today'); await atTop(page, '2026-12-30')
    if (width >= 600) {
      await record(page); await page.mouse.move(width / 2 + 100, height - 120)
      for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 90); await page.waitForTimeout(60) }
      await page.waitForTimeout(400)
      const passed = await seen(page), order = passed.map(day => Date.parse(`${day}, ${day.startsWith('Dec') ? 2026 : 2027}`))
      assert.ok(passed.length > 2 && order.every((day, i) => !i || day > order[i - 1]), `wheel: ${passed}`)
      await page.getByRole('button', { name: 'Today', exact: true }).click(); await shows(page, '2026-12-30', 'Today after the wheel')
    }
    // A tap goes straight to its day, and the days on the way are not marked
    await scrollTo(page, '2027-01-04'); await shows(page, '2027-01-04', 'scrolling')
    await record(page); await button(page, '2027-01-08').click(); await shows(page, '2027-01-08', 'tap'); await atTop(page, '2027-01-08'); await shows(page, '2027-01-08', 'after the tap')
    assert.deepEqual(await seen(page), ['January 4', 'January 8'])
    await record(page); await button(page, '2027-01-05').click(); await shows(page, '2027-01-05', 'tap back'); await atTop(page, '2027-01-05'); await shows(page, '2027-01-05', 'after the tap back')
    assert.deepEqual(await seen(page), ['January 8', 'January 5'])
    // The same date again after scrolling away
    await scrollTo(page, '2027-01-12'); await shows(page, '2027-01-12', 'scrolling')
    await page.getByRole('button', { name: 'Previous week' }).click(); await shows(page, '2027-01-04', 'previous week'); await atTop(page, '2027-01-04')
    await button(page, '2027-01-05').click(); await shows(page, '2027-01-05', 'same date again'); await atTop(page, '2027-01-05')
    // A day without orders, then on from there
    await button(page, '2027-01-07').click(); await shows(page, '2027-01-07', 'empty day'); await atTop(page, '2027-01-07')
    await scrollTo(page, '2027-01-08'); await shows(page, '2027-01-08', 'on from the empty day')
    await page.getByRole('button', { name: 'Next week' }).click(); await shows(page, '2027-01-11', 'next week'); await atTop(page, '2027-01-11')
    // The last day reaches the top
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await shows(page, '2027-01-20', 'the end')
    // Tapping two dates quickly: the last one wins
    await page.getByRole('button', { name: 'Previous week' }).click(); await button(page, '2027-01-12').click(); await button(page, '2027-01-14').click(); await shows(page, '2027-01-14', 'two taps'); await page.waitForTimeout(1200); console.log('two quick taps, px from place', width, await rowTop(page, '2027-01-14')); await shows(page, '2027-01-14', 'two taps, later')
    // Search, history, an order and back: the marked date is the day on the screen each time
    const honest = async what => { await page.locator('.week-strip').waitFor(); await page.waitForTimeout(700)
      const top = await page.evaluate(() => { const line = document.querySelector('.schedule-topbar').getBoundingClientRect().bottom + 24; return [...document.querySelectorAll('[data-day]')].filter(row => row.getBoundingClientRect().top <= line).at(-1).dataset.day })
      assert.equal(await marked(page), name(top), what) }
    await scrollTo(page, '2027-01-02'); await shows(page, '2027-01-02', 'scrolling')
    await page.getByRole('button', { name: 'Search orders' }).click(); await page.getByRole('searchbox').fill('client 5'); await page.locator('.schedule-card').first().waitFor()
    await page.getByRole('button', { name: 'Close search' }).click(); await honest('after search')
    await page.getByRole('button', { name: 'History', exact: true }).click(); await page.getByRole('button', { name: 'Upcoming', exact: true }).click(); await honest('after history')
    await scrollTo(page, '2027-01-04'); await shows(page, '2027-01-04', 'scrolling')
    await page.locator('[data-day="2027-01-04"] .schedule-card-open').click(); await page.locator('.job-head').waitFor()
    await page.locator('.job-head').getByRole('button', { name: 'Back' }).click(); await honest('after an order')
    if (width >= 600) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log('ok', width)
    await page.context().close()
  }))
  assert.deepEqual(problems, [])
} finally { await browser.close(); server.close() }
