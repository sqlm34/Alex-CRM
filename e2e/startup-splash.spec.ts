import { test, expect } from '@playwright/test'

test('Android opens straight to the CRM without a splash', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.assign(window, {
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [{ name: 'App', methods: [
          { name: 'addListener', rtype: 'callback' },
          { name: 'removeListener', rtype: 'promise' },
        ] }],
        nativeCallback: () => 'test-listener',
        nativePromise: async () => ({}),
      },
    })
  })
  await page.route('**/*', route => new URL(route.request().url()).port === '5186'
    ? route.continue() : route.fulfill({ json: [] }))
  await page.goto('/')
  await expect(page.locator('#root main').first()).toBeVisible()
  await expect(page.locator('.startup-splash')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveClass(/android-startup/)
})
