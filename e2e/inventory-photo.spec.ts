import { test, expect, devices } from '@playwright/test'

test.use({ viewport: devices['Pixel 7'].viewport, hasTouch: true, isMobile: true })

test('inventory thumbnail opens a viewport-sized photo and returns to the same part', async ({ page }) => {
  const owner = { id: 'photo-test-owner', name: 'Owner', role: 'owner', email: 'owner@example.com' }
  const part = { id: 'photo-test', name: 'Synthetic heating element', part_number: 'TEST-8544771', brand: 'Test', suppliers: 'Test', quantity: 1, value_cents: 1925, low_stock: 0, photo_key: 'fixture' }
  const noPhoto = { ...part, name: 'Part with no photo', id: 'no-photo', part_number: 'TEST-EMPTY', photo_key: null }
  const writes: string[] = []
  let reads = 0
  await page.addInitScript(user => localStorage.setItem('alex-crm-auth', JSON.stringify({ token: 'test-only', user })), owner)
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, OPTIONS' }
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^.*(?=\/api\/)/, '')
    if (url.hostname === '127.0.0.1' && !path.startsWith('/api/')) return route.continue()
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors})
    if (route.request().method() !== 'GET' && path.startsWith('/api/inventory/')) writes.push(path)
    if (path === '/api/inventory/parts/photo-test/photo') {
      reads++
      expect(route.request().headers()['authorization']).toBe('Bearer test-only')
      return route.fulfill({ headers: cors, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700"><rect width="1000" height="700" fill="blue"/></svg>' })
    }
    return route.fulfill({ headers: cors, json: path === '/api/auth/me' ? owner : path === '/api/inventory/parts' ? { parts: [part,noPhoto] } : path.startsWith('/api/inventory/parts/') ? { batches: [], movements: [] } : [] })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open menu', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Parts Inventory', exact: true }).click()
  await page.getByRole('button', { name: /Synthetic heating element/ }).tap()
  const detail = page.locator('dialog.inventory-dialog[open]')
  const trigger = detail.getByRole('button', { name: 'View full photo: Synthetic heating element' })
  const viewer = page.getByRole('dialog', { name: 'Photo: Synthetic heating element', exact: true })
  await trigger.tap()
  await expect(viewer.getByRole('img')).toBeVisible()
  await expect.poll(() => viewer.getByRole('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1000)
  expect(await viewer.boundingBox()).toEqual({x: 0, y: 0, width: await page.evaluate(() => innerWidth), height: await page.evaluate(() => innerHeight)})
  await expect(viewer.getByRole('img')).toHaveCSS('object-fit', 'contain')
  await page.setViewportSize({width: 844, height: 390})
  expect(await viewer.boundingBox()).toEqual({x: 0, y: 0, width: await page.evaluate(() => innerWidth), height: await page.evaluate(() => innerHeight)})
  const photoReads = reads
  await viewer.getByRole('button', { name: 'Close photo', exact: true }).tap()
  await expect(viewer).toBeHidden()
  await expect(detail.getByRole('heading', { name: 'Synthetic heating element' })).toBeVisible()
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()
  await expect(detail).toBeVisible()
  await trigger.tap()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('alexNativeBackSwipe')))
  await expect(viewer).toBeHidden()
  await expect(detail).toBeVisible()
  expect(reads).toBe(photoReads)
  await detail.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: /Part with no photo/ }).click()
  await expect(detail.getByRole('button', { name: /View full photo/ })).toHaveCount(0)
  expect(writes).toEqual([])
})
