import { expect, test } from '@playwright/test'
import { manualPartExpense } from '../shared/manualPartExpense'

for (const width of [320, 1280]) test(`manual costs and optional photo without AI scanning at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 })
  await page.clock.setFixedTime(new Date('2026-12-02T15:00:00Z'))
  const owner = { id:'owner',email:'owner@example.com',name:'Owner',role:'owner' }
  const job = { id:'manual-job',customer:'Manual Cost Test',phone:'3175550123',address:'Test address',appliance:'Dryer',issue:'Test',service_date:'2026-12-02',service_window:'1:00 PM - 3:00 PM',status:'scheduled',invoice:450,paid:false,created_at:'2026-12-02T12:00:00Z',created_by_user_id:'owner',finance_items:[],model_photo_attachments:[],payments:[] }
  const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1cAAAAASUVORK5CYII=', 'base64')
  let submissions = 0, uploads = 0, scans = 0, movements = 0, firstRequestId = ''
  type Record = { id: string; attachment_id: string; is_manual: true; status: 'confirmed' | 'voided'; data: ReturnType<typeof manualPartExpense> }
  const records: Record[] = []
  await page.addInitScript(user=>localStorage.setItem('alex-crm-auth',JSON.stringify({token:'test-only',user})),owner)
  await page.route('**/*',async route => {
    const url = new URL(route.request().url())
    if (url.port === '5186') return route.continue()
    let body: unknown = []
    if (url.pathname === '/api/auth/me') body = owner
    else if (url.pathname === '/api/jobs') body = [job]
    else if (url.pathname === '/api/jobs/manual-job') body = job
    else if (url.pathname.endsWith('/receipts/manual')) {
      submissions++
      const payload = route.request().postDataJSON()
      if (submissions === 1) {
        firstRequestId = payload.requestId
        expect(payload.attachmentId).toBe('part-photo')
        records.push({ id: payload.requestId, status:'confirmed', attachment_id:'part-photo', is_manual:true, data:manualPartExpense(payload) })
        return route.abort('failed')
      }
      if (submissions === 2) {
        expect(payload.requestId).toBe(firstRequestId)
        expect(payload.attachmentId).toBe('part-photo')
      } else {
        expect(payload.attachmentId).toBeUndefined()
        records.push({ id: payload.requestId, status:'confirmed', attachment_id:'', is_manual:true, data:manualPartExpense(payload) })
      }
      body={ receipt:records.find(r=>r.id===payload.requestId) }
    } else if(url.pathname.endsWith('/receipts')) {
      if (route.request().method() === 'POST') scans++
      body={receipts:records,aiEnabled:false}
    } else if (url.pathname.endsWith('/void')) {
      records[0].status='voided'; body={receipt:records[0]}
    } else if (url.pathname.endsWith('/uploads')) {
      uploads++; body={attachment:{id:'part-photo',upload_status:'pending'},upload:{url:'https://synthetic.invalid/upload',headers:{'Content-Type':'image/png'}}}
    } else if (url.pathname.endsWith('/complete')) body={attachment:{id:'part-photo',upload_status:'ready'}}
    else if (url.pathname === '/upload') return route.fulfill({status:200,body:''})
    else if (url.pathname.endsWith('/url')) body={url:'https://synthetic.invalid/part.png'}
    else if (url.hostname==='synthetic.invalid') return route.fulfill({contentType:'image/png',body:photo})
    else if (url.pathname.endsWith('/usage')) body={usage:[]}
    else if (url.pathname.endsWith('/inventory/parts')) body={parts:[]}
    else if (url.pathname.endsWith('/movements')) movements++
    return route.fulfill({json:body})
  })
  async function openCosts() {
    await page.getByRole('button',{name:/Manual Cost Test/}).click()
    await page.getByRole('button',{name:'Finance',exact:true}).click()
    await page.getByRole('button',{name:'Costs',exact:true}).click()
  }
  await page.goto('/'); await openCosts()
  const costs=page.locator('.receipt-costs')
  const openMenu=()=>costs.getByRole('button',{name:'Add receipt',exact:true}).click()
  const manual=()=>costs.getByRole('button',{name:'Add part manually'}).click()
  await expect(costs.getByRole('button',{name:'Add from Inventory'})).toHaveCount(0)
  await openMenu()
  await expect(costs.getByRole('button',{name:'Take photo'})).toBeDisabled()
  await expect(costs.getByRole('button',{name:'Choose file'})).toBeDisabled()
  await costs.getByRole('button',{name:'Add from Inventory'}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button',{name:'Close inventory'}).click()
  await openMenu(); await manual()
  const form=costs.locator('form.receipt-review')
  await expect(form.getByLabel('Supplier', { exact: true })).toHaveCount(0)
  await expect(form.getByLabel('Supplier order or invoice number')).toHaveCount(0)
  await form.getByLabel('Part name').fill('Drive belt')
  await form.getByLabel('Part number').fill('WP123')
  await form.getByLabel('Unit cost (USD)').fill('12.34')
  await form.getByLabel('Quantity').fill('3')
  await expect(form.getByText('$37.02')).toBeVisible()
  const chooser=page.waitForEvent('filechooser')
  await form.getByRole('button',{name:'Add photo (optional)'}).click()
  await (await chooser).setFiles({name:'belt.png',mimeType:'image/png',buffer:photo})
  await expect(form.getByAltText('Selected part photo')).toBeVisible()
  await form.getByRole('button',{name:'Save part expense'}).click()
  await expect(costs.getByRole('alert')).toContainText('Connection interrupted')
  await form.getByRole('button',{name:'Save part expense'}).click()
  const entry=costs.locator('article').filter({hasText:'Drive belt'})
  await expect(entry.getByText('$37.02')).toBeVisible()
  await expect(entry.getByText('WP123 · 3 × $12.34 · Manual expense')).toBeVisible()
  await expect(entry.locator('img')).toBeVisible()
  await page.reload(); await openCosts()
  await expect(entry.locator('img')).toBeVisible()
  await openMenu(); await manual()
  await form.getByLabel('Part name').fill('Screw')
  await form.getByLabel('Part number').fill('SCR123')
  await form.getByLabel('Unit cost (USD)').fill('1.25')
  await form.getByRole('checkbox',{name:'Already paid to the supplier (sync to Nestwise)'}).check()
  await form.getByLabel('Supplier', { exact:true }).fill('Example Supplier')
  await form.getByLabel('Supplier order or invoice number').fill('SYNTHETIC-123')
  await form.getByLabel('Date paid').fill('2026-12-02')
  await form.getByRole('button',{name:'Save part expense'}).click()
  await expect(costs.getByText(/Paid purchase.*SYNTHETIC-123/)).toBeVisible()
  await expect(costs.locator('.receipt-summary').getByText('$38.27', {exact:true})).toBeVisible()
  await entry.getByRole('button',{name:'Void expense'}).click()
  await entry.getByRole('button',{name:'Confirm void'}).click()
  await expect(entry.getByText(/Voided manual expense/)).toBeVisible()
  await expect(costs.locator('.receipt-summary').getByText('$1.25', {exact:true})).toBeVisible()
  expect([uploads,scans,movements,records.length]).toEqual([1,0,0,2])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1)
})
