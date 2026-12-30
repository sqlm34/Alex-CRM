import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const cssSource = readFileSync(new URL('../src/App.css', import.meta.url), 'utf8')

const loadDates = () => import(`data:text/javascript;base64,${Buffer.from(ts.transpileModule(readFileSync(new URL('../src/crmDates.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText).toString('base64')}`)

test('one menu stays mounted: the side bar on a computer, the More sheet on a phone', () => {
  const redesign = readFileSync(new URL('../src/redesign.css', import.meta.url), 'utf8')
  assert.match(appSource, /<aside className=\{`sidebar \$\{menuOpen \? 'open' : ''\}`\}/)
  assert.match(appSource, /aria-hidden=\{!menuOpen && !wide\}/)
  assert.match(redesign, /@media \(max-width: 860px\)[\s\S]*\.sidebar\b/)
  assert.match(redesign, /@media \(min-width: 861px\)[\s\S]*\.sidebar\b/)
})

test('New job and Time off moved from topbar into the drawer', () => {
  const header = appSource.match(/<header className=\{`topbar[\s\S]*?<\/header>/)?.[0] || ''
  const drawer = appSource.match(/<aside className=\{`sidebar[\s\S]*?<\/aside>/)?.[0] || ''
  assert.doesNotMatch(header, /New job|Time off/)
  assert.match(drawer, /onClick=\{openNewJob\}[\s\S]*New job/)
  assert.match(drawer, /onClick=\{openTimeOff\}[\s\S]*Time off/)
  assert.doesNotMatch(appSource, /const showNewJobButton/)
})

test('menu order: New job, Schedule, Clients, Calls, Statistics, Inventory, Time off, Settings, Log out', () => {
  const drawer = appSource.match(/<aside className=\{`sidebar[\s\S]*?<\/aside>/)?.[0] || ''
  let previous = -1
  for (const label of ['New job', '<span>Schedule', '<span>Clients', '<span>Calls', '<span>Statistics', '<span>Inventory', '<span>Time off', '<span>Settings', 'Log out']) {
    const next = drawer.indexOf(label)
    assert.ok(next > previous, `${label} should appear after the previous menu item`)
    previous = next
  }
})

test('drawer actions close the menu before opening action screens', () => {
  assert.match(appSource, /const openNewJob = \(\) => \{[\s\S]*setMenuOpen\(false\)[\s\S]*setPage\('new'\)/)
  assert.match(appSource, /const openTimeOff = \(\) => \{[\s\S]*setMenuOpen\(false\)[\s\S]*setTimeOffOpen\(true\)/)
  assert.match(appSource, /const signOut = useCallback\(\(\) => \{[\s\S]*setMenuOpen\(false\)[\s\S]*setAuth\(null\)/)
})

test('brand colors and gradients match alex-repair.com tokens', () => {
  for (const token of ['#14325A', '#77B0E8', '#FFC700', '#2581D9', '#2c5181', '#163568', '#636060']) {
    assert.ok(cssSource.includes(token), `${token} should be present`)
  }
  assert.ok(cssSource.includes('linear-gradient(to right, #142f57, #113261, #0f346a, #0c3774, #0c397e)'))
  assert.ok(cssSource.includes('linear-gradient(90deg, rgba(119, 176, 232, 0.18) 0%, rgba(255, 199, 0, 0.14) 100%)'))
})

test('Unbounded font is applied across the app controls', () => {
  assert.match(cssSource, /@import url\('https:\/\/fonts\.googleapis\.com\/css2\?family=Unbounded/)
  assert.match(cssSource, /--alex-font: 'Unbounded', sans-serif/)
  assert.match(cssSource, /\.app-shell \{[\s\S]*font-family: var\(--alex-font\)/)
  assert.match(cssSource, /\.app-shell button,[\s\S]*\.app-shell select \{[\s\S]*font-family: var\(--alex-font\)/)
})

test('dates outside this year carry the year; money dates always do', async () => {
  const { dayHeading, shortDay } = await loadDates()
  assert.deepEqual(dayHeading('2026-12-28', '2026-12-27'), { name: 'Tomorrow', date: 'Dec 28' })
  assert.equal(shortDay('2027-01-05', '2026-12-27'), 'Tue, Jan 5, 2027')
  assert.equal(shortDay('2026-12-21', '2026-12-27'), 'Mon, Dec 21')
  assert.match(appSource, /function formatPaymentDate[\s\S]*year: 'numeric'/)
})

test('Schedule startup Jobs history and swipe-back behavior remain wired', () => {
  assert.match(appSource, /const \[page, setPage\] = useState<Page>\('schedule'\)/)
  assert.match(appSource, /const historyList = \(\) => <JobHistoryList/)
  assert.match(appSource, /const scheduleList = \(\) => <ScheduleTimeline/)
  assert.match(appSource, /: page === 'dashboard' \? historyList\(\) : page === 'schedule' \? scheduleList\(\) :/)
  assert.match(appSource, /const swipeBackEdgePx = 32/)
  assert.match(appSource, /deltaX >= swipeBackMinDeltaX[\s\S]*handleAppBack\(\)/)
})

test('booking page remains isolated from authenticated navigation changes', () => {
  assert.match(appSource, /if \(isBookingPage\) \{[\s\S]*<BookingPage/)
  assert.doesNotMatch(appSource, /BookingPage[\s\S]{0,1200}menu-trigger/)
})
