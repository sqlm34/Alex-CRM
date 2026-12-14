import { expect, test, type Page } from '@playwright/test'

const owner = { id: 'owner-test', email: 'owner@example.com', name: 'Owner', role: 'owner', approved: true }
const dayOff = { id: 'test-day-off', blocked_date: '2026-12-14', all_day: true, service_window: null, reason: 'Test day off' }

async function openSchedule(page: Page) {
  let blocks: typeof dayOff[] = []
  let blockReads = 0
  await page.clock.install({ time: new Date('2026-12-14T18:00:00Z') })
  await page.addInitScript(user => localStorage.setItem('alex-crm-auth', JSON.stringify({ token: 'test-only', user })), owner)
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/me') return route.fulfill({ json: owner })
    if (path === '/api/availability-blocks') {
      blockReads++
      return route.fulfill({ json: blocks })
    }
    return route.fulfill({ json: [] })
  })
  await page.goto('/')
  await expect.poll(() => blockReads).toBeGreaterThan(0)
  await expect(page.locator('.schedule-time-off')).toHaveCount(0)
  return { setDayOff: (enabled: boolean) => { blocks = enabled ? [dayOff] : [] } }
}

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

test('pull to refresh fetches and renders a server-side day off without reopening', async ({ page }) => {
  const schedule = await openSchedule(page)
  schedule.setDayOff(true)
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    const target = document.querySelector('main')!
    const swipe = (type: string, y: number) => {
      const touch = new Touch({ identifier: 1, target, clientX: 120, clientY: y })
      target.dispatchEvent(new TouchEvent(type, {
        bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [touch],
      }))
    }
    swipe('touchstart', 100)
    swipe('touchmove', 300)
    swipe('touchend', 300)
  })
  await expect(page.locator('.schedule-time-off')).toContainText('Test day off', { timeout: 5000 })
  await expect(page.getByRole('status', { name: 'Refreshing' })).toHaveCount(0)
})

test('the open schedule receives additions and refreshes immediately when resumed', async ({ page }) => {
  const schedule = await openSchedule(page)
  schedule.setDayOff(true)
  await page.clock.runFor(10100)
  await expect(page.locator('.schedule-time-off')).toContainText('All day')
  schedule.setDayOff(false)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.locator('.schedule-time-off')).toHaveCount(0, { timeout: 5000 })
})
