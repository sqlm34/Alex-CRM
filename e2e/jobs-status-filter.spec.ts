import { test, expect } from '@playwright/test'

for (const width of [390, 1280]) test(`Jobs status filters at ${width}px`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 844 })
  const user = { id: 'owner', email: 'owner@example.com', name: 'Owner', role: 'owner' }
  const jobs = ['complete', 'canceled', 'scheduled', 'complete'].map((status, i) => ({
    id: `filter-${i}`, customer: ['Done Alpha', 'Cancelled Beta', 'Scheduled Gamma', 'Done Delta'][i],
    phone: '', address: '', appliance: 'Dryer', issue: 'Test',
    service_date: '2026-11-10', service_window: '1:00 PM - 3:00 PM', status, invoice: 150,
    paid: true, created_at: `2026-11-10T12:0${i}:00Z`, created_by_user_id: 'owner',
    finance_items: [], model_photo_attachments: [], payments: [],
  }))
  const writes: string[] = []
  await page.addInitScript(user => localStorage.setItem('alex-crm-auth', JSON.stringify({ token: 'test', user })), user)
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(baseURL!).origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname.startsWith('/api/jobs') && !['GET', 'OPTIONS'].includes(route.request().method())) writes.push(url.pathname)
    const job = jobs.find(j => url.pathname === `/api/jobs/${j.id}`)
    return route.fulfill({ json: url.pathname === '/api/auth/me' ? user : url.pathname === '/api/jobs' ? jobs : job || (url.pathname.endsWith('/attachments') ? { attachments: [] } : []) })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Schedule', exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Filter jobs by status' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Open menu', exact: true }).click()
  await page.getByRole('button', { name: 'Jobs', exact: true }).click()

  const heading = page.getByRole('heading', { name: 'Jobs', exact: true })
  const group = page.getByRole('group', { name: 'Filter jobs by status' })
  const done = group.getByRole('button', { name: 'Done', exact: true })
  const cancelled = group.getByRole('button', { name: 'Cancelled', exact: true })
  const cards = page.locator('[data-history-job-id]')
  await expect(cards).toHaveCount(3)
  await expect(group).toBeVisible()
  const [h, a, b] = await Promise.all([heading.boundingBox(), done.boundingBox(), cancelled.boundingBox()])
  expect(a!.y).toBeGreaterThan(h!.y)
  expect(a!.y).toBe(b!.y)
  expect(a!.x + a!.width).toBeLessThan(b!.x)
  expect(await done.evaluate(el => getComputedStyle(el).backgroundColor))
    .toBe(await cards.locator('.schedule-status-badge.complete').first().evaluate(el => getComputedStyle(el).backgroundColor))
  expect(await cancelled.evaluate(el => getComputedStyle(el).backgroundColor))
    .toBe(await cards.locator('.schedule-status-badge.canceled').first().evaluate(el => getComputedStyle(el).backgroundColor))
  await expect(done).toHaveAttribute('aria-pressed', 'false')
  await expect(cancelled).toHaveAttribute('aria-pressed', 'false')

  await done.focus()
  await done.press('Enter')
  await expect(done).toHaveAttribute('aria-pressed', 'true')
  await expect(cards).toHaveCount(2)
  await expect(cards.locator('.schedule-status-badge.complete')).toHaveCount(2)
  await cancelled.click()
  await expect(done).toHaveAttribute('aria-pressed', 'false')
  await expect(cancelled).toHaveAttribute('aria-pressed', 'true')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Cancelled Beta')
  await cards.first().getByRole('button').click()
  await expect(page.locator('.workiz-job-header')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('alexNativeBackSwipe')))
  await expect(cancelled).toHaveAttribute('aria-pressed', 'true')
  await expect(cards).toHaveCount(1)

  await page.getByRole('button', { name: 'Open menu', exact: true }).click()
  const search = page.getByRole('textbox', { name: 'Search customer, phone, address' })
  await search.fill('Done Alpha')
  await page.getByRole('button', { name: 'Jobs', exact: true }).click()
  await expect(cards).toHaveCount(0)
  await expect(page.getByText('No cancelled jobs', { exact: true })).toBeVisible()
  await done.click()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Done Alpha')
  await done.click()
  await expect(done).toHaveAttribute('aria-pressed', 'false')
  await expect(cards).toHaveCount(1)
  expect(writes).toEqual([])
})
