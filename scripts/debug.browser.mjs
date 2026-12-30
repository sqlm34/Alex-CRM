// Walks the schedule in a real browser: the marked date has to be the day on the screen. All people are invented, nothing leaves this computer.
// SITE=<folder with index.html> [EXPECT_OLD=1] node scripts/schedule-day.browser.mjs   Pictures: artifacts/schedule-day
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium } from '@playwright/test'

const site = resolve(process.env.SITE), out = resolve('artifacts/schedule-day-debug'), origin = 'http://127.0.0.1:5192'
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
  for (const pause of [0, 40, 1200]) for (const start of ['end', 'near']) {
    const page = await openSchedule(1280, 900), old = Boolean(process.env.EXPECT_OLD)
    await page.getByRole('button', { name: 'Next week' }).click(); await page.waitForTimeout(100); await page.getByRole('button', { name: 'Next week' }).click(); await page.waitForTimeout(1200)
    if (start === 'end') { await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(600) }
    await page.evaluate(() => { window.trace = []; const t0 = performance.now(); const f = () => { const g = d => { const r = document.querySelector(`[data-day="${d}"]`); return r ? Math.round(r.getBoundingClientRect().top - document.querySelector('.schedule-topbar').getBoundingClientRect().bottom) : '-' }
      const line = [Math.round(scrollY), g('2027-01-11'), g('2027-01-12'), g('2027-01-14'), g('2027-01-20'), document.querySelector('.week-days [aria-pressed=true]')?.innerText.replace(/\s/g, ''), document.documentElement.scrollHeight].join(' '); if (window.trace.at(-1)?.split('| ')[1] !== line) window.trace.push(Math.round(performance.now() - t0) + '| ' + line); requestAnimationFrame(f) }; f() })
    if (old || start === 'near') await button(page, '2027-01-11').click(); else await page.getByRole('button', { name: 'Previous week' }).click()
    await page.waitForTimeout(pause); await button(page, '2027-01-12').click(); await page.waitForTimeout(pause); await button(page, '2027-01-14').click(); await page.waitForTimeout(1500)
    const trace = await page.evaluate(() => window.trace)
    console.log('RESULT', old ? 'old' : 'new', start, pause, await rowTop(page, '2027-01-14')); if (pause === 0 || Math.abs(await rowTop(page, '2027-01-14')) > 2) console.log(trace.slice(0, 6).concat('...', trace.slice(-28)).join('\n'))
    await page.context().close()
  }
} finally { await browser.close(); server.close() }
