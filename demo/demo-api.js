// A stand-in for the CRM server: every client, phone, address, price and call below is invented.
// It keeps changes in memory only and never contacts the working CRM.
(() => {
  const API = 'https://crm-demo.invalid'
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Indiana/Indianapolis' }).format(new Date())
  const day = n => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
  const at = (n, time) => `${day(n)}T${time}:00-05:00`
  let counter = 1000
  const uid = () => `demo-${++counter}`
  const clone = value => JSON.parse(JSON.stringify(value))
  const user = { id: 'owner-1', name: 'Alex', email: 'owner@example.com', role: window.demoRole || 'owner', provider: 'password', phone: null }

  const people = {
    nora: ['Nora Whitfield', '(317) 555-0142', 'nora@example.com', '1180 Maple Hollow Dr, Carmel, IN 46033'],
    caleb: ['Caleb Ostrander', '(317) 555-0176', 'caleb@example.com', '9402 Stonebriar Ct, Fishers, IN 46037'],
    priya: ['Priya Raman', '(463) 555-0119', '', '27 Willow Bend Ln, Westfield, IN 46074'],
    desmond: ['Desmond Clarke', '(317) 555-0190', 'desmond@example.com', '615 Harbor Oak St, Noblesville, IN 46060'],
    ingrid: ['Ingrid Solberg', '(317) 555-0133', 'ingrid@example.com', '3318 Old Mill Pass, Zionsville, IN 46077'],
    walter: ['Walter Pruitt', '(317) 555-0158', '', '88 Cedar Point Way, McCordsville, IN 46055'],
  }
  const item = (label, price, quantity = 1, extra = {}) => ({ id: uid(), label, amount: price * quantity / 100, quantity, unitPriceCents: price, baseUnitPriceCents: price, discountCents: 0, taxable: false, taxRateBps: 0, lineTotalCents: price * quantity, priceBookItemId: null, ...extra })
  const pay = (amount, method, n, extra = {}) => ({ id: uid(), amount: amount / 100, method, createdAt: at(n, '14:20'), source: 'offline', status: 'succeeded', ...extra })
  let created = 0
  const job = (id, who, date, window, status, appliance, issue, x = {}) => {
    const [customer, phone, email, address] = people[who]
    const finance_items = x.items || [], payments = x.pays || []
    const total = finance_items.reduce((sum, i) => sum + i.lineTotalCents, 0), paidCents = payments.filter(p => p.status === 'succeeded').reduce((sum, p) => sum + Math.round(p.amount * 100), 0)
    return { id, customer, phone, email, address, appliance, issue, details: '', job_text: x.notes || '', service_date: day(date), service_window: window, status, invoice: total / 100, paid: total > 0 && paidCents >= total,
      recorded_payment_cents: String(paidCents), has_refunded_payment: false, finance_items, payments, model_photo_attachments: [], lat: 39.97, lng: -86.12, created_at: `2026-11-01T12:${String(created++).padStart(2, '0')}:00Z`,
      created_by_user_id: x.tech === null ? null : 'owner-1', technician_name: x.tech === null ? null : 'Alex', technician_email: x.tech === null ? null : 'owner@example.com', booking_source: x.source || null, booking_source_detail: x.detail || null }
  }
  const jobs = [
    job('D-1', 'priya', -12, '3:00 PM - 5:00 PM', 'canceled', 'LG dryer', 'Squeaking noise.', { source: 'website' }),
    job('D-2', 'ingrid', -10, '9:00 AM - 11:00 AM', 'complete', 'Frigidaire refrigerator', 'Water under the crisper drawers.', { source: 'google_maps', notes: 'Defrost drain cleared.', items: [item('Labor', 17500)], pays: [pay(17500, 'Tap to Pay', -10, { source: 'stripe', processingFeeCents: 508 })] }),
    job('D-3', 'desmond', -7, '1:00 PM - 3:00 PM', 'complete', 'Maytag washer', 'Lid lock error.', { detail: 'phone_assistant', notes: 'Lid lock replaced.', items: [item('Labor', 14000), item('Lid lock', 7200)], pays: [pay(14000, 'Venmo', -7)] }),
    job('D-4', 'nora', -1, '9:00 AM - 11:00 AM', 'complete', 'Whirlpool dryer', 'No heat, drum turns. Vent was cleaned last month.', { source: 'website', notes: 'Heating element open. Replaced element and thermal fuse. Tested 20 minutes.', items: [item('Labor', 16000), item('Heating element', 9500), item('Thermal fuse', 1800)], pays: [pay(27300, 'Zelle', -1)] }),
    job('D-5', 'caleb', 0, '11:00 AM - 1:00 PM', 'scheduled', 'Samsung refrigerator', 'Not cooling. Freezer works sometimes. Clicking sound from the back.', { detail: 'phone_assistant', items: [item('Service call', 8900)] }),
    job('D-6', 'priya', 0, '1:00 PM - 3:00 PM', 'scheduled', 'LG washer', 'Drain pump is loud and leaks at the front.', { notes: 'Second visit. Bring pump AHA75693424 and new hose clamps.', items: [item('Labor', 15000), item('Drain pump', 11000), item('Hose clamps', 600, 2)], pays: [pay(11000, 'Check', -6, { reference: '2208' })] }),
    job('D-7', 'desmond', 1, '9:00 AM - 11:00 AM', 'new', 'Bosch dishwasher', 'Does not drain, error E24.', { source: 'google', tech: null }),
    job('D-8', 'ingrid', 1, '1:00 PM - 3:00 PM', 'scheduled', 'GE oven', 'Bake element does not heat, broil works.', { source: 'website', detail: 'voice_assistant', items: [item('Service call', 8900)] }),
    job('D-9', 'nora', 2, '11:00 AM - 1:00 PM; 3:00 PM - 5:00 PM', 'scheduled', 'KitchenAid ice maker', 'Makes no ice, water line is open.'),
  ]
  const drafts = [{ ...job('D-DRAFT', 'walter', 1, '11:00 AM - 1:00 PM', 'new', 'Electrolux dryer', 'Stops after 5 minutes.') }]
  let blocks = [
    { id: 'off-1', blocked_date: today, all_day: false, service_window: '3:00 PM - 5:00 PM', reason: 'Personal' },
    { id: 'off-2', blocked_date: day(4), all_day: true, service_window: null, reason: 'Holiday' },
  ]
  let book = [['Service call', 8900, 'Labor', false, true], ['Labor', 15000, 'Labor', false, true], ['Drain pump', 11000, 'Parts', true, true], ['Thermal fuse', 1800, 'Parts', true, true], ['Refrigerant recharge', 24000, 'Labor', false, false]]
    .map(([name, unit_price_cents, category, taxable, active]) => ({ id: uid(), name, description: '', category, unit_price_cents, taxable, active }))
  let users = [
    { user_id: 'owner-1', email: 'owner@example.com', role: 'owner', name: 'Alex', phone: null, approved: true, now_online: true },
    { user_id: 'tech-1', email: 'sam@example.com', role: 'technician', name: 'Sam Porter', phone: '(317) 555-0121', approved: true, now_online: true },
    { user_id: null, email: 'leo@example.com', role: 'technician', name: 'Leo Hart', phone: '(317) 555-0114', approved: false },
  ]
  const picture = (title, tone) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="${tone}"/><rect x="110" y="250" width="680" height="400" rx="26" fill="#fff"/><text x="450" y="420" font-family="sans-serif" font-size="58" font-weight="700" text-anchor="middle" fill="#11233d">${title}</text><text x="450" y="520" font-family="sans-serif" font-size="40" text-anchor="middle" fill="#56616f">sample picture</text></svg>`
    return `data:image/svg+xml,${encodeURIComponent(svg)}`
  }
  const file = (job_id, name, kind, tone, x = {}) => ({ id: uid(), source: 'r2', job_id, display_name: name, original_filename: name, mime_type: kind === 'image' ? 'image/jpeg' : kind === 'video' ? 'video/mp4' : 'application/pdf', kind, size_bytes: 824000, width: 900, height: 900, duration_ms: null, upload_status: 'ready', created_at: at(-1, '10:12'), deleted_at: null, hidden_at: null, preview: picture(name, tone), ...x })
  const files = [
    file('D-4', 'Model label', 'image', '#6f8296'), file('D-4', 'Burnt element', 'image', '#8a6f5a'), file('D-4', 'Parts receipt', 'image', '#7b8a6f'),
    file('D-5', 'Model label', 'image', '#6f8296'), file('D-6', 'Model label', 'image', '#6f8296'), file('D-6', 'Leak', 'image', '#4f6d8a'), file('D-6', 'Estimate', 'document', '#8b8f96'),
    file('D-6', 'Blurred label', 'image', '#9aa3ad', { hidden_at: at(-1, '11:00') }),
  ]
  const receiptData = (supplier, name, partNumber, cents, x = {}) => ({ supplier, date: day(-2), currency: 'USD', items: [{ description: name, partNumber, amountCents: cents, quantity: 1 }], subtotalCents: cents, taxCents: 0, shippingCents: 0, totalCents: cents, expenseCents: cents, ...x })
  const receipts = { 'D-4': [{ id: uid(), attachment_id: files[2].id, status: 'confirmed', data: receiptData('Reliable Parts', 'Heating element', 'WP8544771', 6840), created_at: at(-1, '12:00'), confirmed_at: at(-1, '12:01') }] }
  const parts = [
    { id: 'part-1', name: 'Drain pump', part_number: 'AHA75693424', brand: 'LG', location: 'Van, bin 3', notes: '', models: 'WM3400, WM3600', low_stock: 1, lots: [{ id: uid(), supplier: 'Reliable Parts', purchase_date: day(-18), quantity: 3, remaining: 2, total: 16200, remaining_cents: 10800 }] },
    { id: 'part-2', name: 'Thermal fuse', part_number: '3392519', brand: 'Whirlpool', location: 'Van, bin 1', notes: '', models: 'Most Whirlpool dryers', low_stock: 2, lots: [{ id: uid(), supplier: 'Marcone', purchase_date: day(-30), quantity: 4, remaining: 1, total: 2480, remaining_cents: 620 }] },
    { id: 'part-3', name: 'Water inlet valve', part_number: 'DA97-22098A', brand: 'Samsung', location: 'Garage, shelf 2', notes: '', models: 'RF28 series', low_stock: 1, lots: [{ id: uid(), supplier: 'Reliable Parts', purchase_date: day(-18), quantity: 3, remaining: 3, total: 11250, remaining_cents: 11250 }] },
    { id: 'part-4', name: 'Bake element', part_number: 'WB44T10010', brand: 'GE', location: 'Garage, shelf 1', notes: '', models: 'JB series', low_stock: 1, lots: [{ id: uid(), supplier: 'Marcone', purchase_date: day(-75), quantity: 1, remaining: 0, total: 6760, remaining_cents: 0 }] },
  ]
  parts.forEach(p => { p.moves = p.lots.map(l => ({ id: uid(), kind: 'stock_in', quantity: l.quantity, reason: l.supplier, created_at: l.purchase_date + 'T15:00:00Z' })); p.created_at = p.lots[0].purchase_date })
  const usage = [{ id: uid(), job_id: 'D-6', part_id: 'part-1', name: 'Drain pump', part_number: 'AHA75693424', quantity: 1, purchase_cents: 5400, expense_cents: 5400, returned_at: null }]
  const usageReceipt = (jobId, u, supplier) => ({ id: uid(), inventory_usage_id: u.id, attachment_id: null, status: 'confirmed', data: receiptData(supplier, u.name, u.part_number, u.expense_cents), created_at: new Date().toISOString(), confirmed_at: new Date().toISOString() })
  receipts['D-6'] = [usageReceipt('D-6', usage[0], 'Inventory')]
  const partRow = p => ({ id: p.id, name: p.name, part_number: p.part_number, brand: p.brand, location: p.location, notes: p.notes, models: p.models, low_stock: p.low_stock, photo_key: null, created_at: p.created_at,
    quantity: p.lots.reduce((n, l) => n + l.remaining, 0), value_cents: p.lots.reduce((n, l) => n + l.remaining_cents, 0), suppliers: [...new Set(p.lots.map(l => l.supplier))].join(', '), last_purchase: p.lots.at(-1)?.purchase_date, purchase_dates: p.lots.map(l => l.purchase_date) })
  const addLot = (part, purchase) => {
    const total = Number(purchase.totalCents || 0), quantity = Number(purchase.quantity || 1)
    part.lots.push({ id: uid(), supplier: purchase.supplier || 'Supplier', purchase_date: purchase.date || today, quantity, remaining: quantity, total, remaining_cents: total })
    part.moves.unshift({ id: uid(), kind: 'stock_in', quantity, reason: purchase.supplier || '', created_at: new Date().toISOString() })
  }
  const take = (part, quantity) => {
    let left = quantity, cost = 0
    if (part.lots.reduce((n, l) => n + l.remaining, 0) < quantity) throw Object.assign(new Error('Not enough stock'), { status: 409 })
    for (const lot of part.lots) {
      const n = Math.min(left, lot.remaining); if (!n) continue
      const cents = Math.floor(lot.remaining_cents * n / lot.remaining)
      lot.remaining -= n; lot.remaining_cents -= cents; cost += cents; left -= n
    }
    return cost
  }
  const call = (id, n, time, x) => ({ id, provider: 'demo', started_at: at(n, time), channel: 'phone', outcome: 'information', summary: '', phone_last_four: '', caller_phone: '', duration_ms: 0, callback_kind: null, support_category: null, consent_source: null, customer: null, reason: null, callback_status: null, cost_cents: 40, latency_ms: 940, job_id: null, location: { city: null, zip: null }, ...x })
  let calls = [
    call('call-1', 0, '08:12', { customer: 'Caleb Ostrander', caller_phone: '(317) 555-0176', duration_ms: 221000, outcome: 'booked', job_id: 'D-5', summary: 'Samsung refrigerator is not cooling. Booked today, 11 AM to 1 PM. The $89 service call was explained.', location: { city: 'Fishers', zip: '46037' }, cost_cents: 41.2 }),
    call('call-2', 0, '07:48', { caller_phone: '(765) 555-0107', duration_ms: 116000, callback_status: 'pending', callback_kind: 'callback', consent_source: 'confirmed_callback_tool', reason: 'Saturday visit', summary: 'Asks if a wall oven can be repaired on a Saturday. Wants a person to call.', location: { city: 'Westfield', zip: '46074' }, cost_cents: 20.7 }),
    call('call-3', -1, '18:20', { channel: 'web', customer: 'Ingrid Solberg', caller_phone: '(317) 555-0133', duration_ms: 245000, outcome: 'booked', job_id: 'D-8', summary: 'GE oven, bake element. Booked by voice on the website for tomorrow.', location: { city: 'Zionsville', zip: '46077' }, cost_cents: 45.5 }),
    call('call-4', -1, '14:31', { customer: 'Marcus Bell', caller_phone: '(317) 555-0185', duration_ms: 138000, callback_status: 'pending', callback_kind: 'callback', support_category: 'missed_visit', consent_source: 'confirmed_callback_tool', reason: 'Wants a new arrival time', summary: 'Missed the arrival window and wants a new time this week.', location: { city: 'Carmel', zip: '46032' }, cost_cents: 25 }),
    call('call-5', -2, '11:40', { caller_phone: '(800) 555-0162', duration_ms: 64000, callback_status: 'pending', callback_kind: 'callback', support_category: 'business_solicitation', reason: 'Offers advertising', summary: 'Offers to place an advertisement for the business.', cost_cents: 11 }),
  ]
  let abandoned = [call('call-6', -2, '11:05', { caller_phone: '(463) 555-0171', duration_ms: 22000, callback_status: 'pending', callback_kind: 'abandoned', outcome: 'abandoned', reason: 'Disconnected before giving a name', summary: 'The caller disconnected before giving a name.', cost_cents: 4, latency_ms: null })]
  let blocked = [{ phone: '(800) 555-0199', blocked: true, reason: 'Advertising calls', updated_at: at(-16, '10:00'), history: [{ blocked: true, reason: 'Advertising calls', created_at: at(-16, '10:00') }] }]
  let settings = { enabled: true, testMode: false, serviceZips: ['46032', '46033', '46037', '46055', '46060', '46074', '46077'], appliances: ['Washer repair', 'Dryer repair', 'Dishwasher repair', 'Oven repair', 'Refrigerator repair'], suspectedSealedSystemDiagnostic: false, diagnosticFee: '$89', transferPhone: '(317) 555-0101', publicPhone: '(317) 555-0100', revision: 4, zipCoverage: { 46077: 'partial' }, zipOnlyZips: ['46055'], northIndianapolis: { primaryZips: ['46240', '46250'], candidateZips: ['46220'] } }
  settings.serviceZips.push('46240', '46250', '46220')

  // One second of soft tone, so the player has something to play.
  const recording = (() => {
    const rate = 8000, n = rate * 3, bytes = new Uint8Array(44 + n), view = new DataView(bytes.buffer), text = (o, s) => [...s].forEach((c, i) => { bytes[o + i] = c.charCodeAt(0) })
    text(0, 'RIFF'); view.setUint32(4, 36 + n, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, n, true)
    for (let i = 0; i < n; i++) bytes[44 + i] = 128 + Math.round(22 * Math.sin(i / rate * 2 * Math.PI * (i < n / 2 ? 330 : 262)))
    let raw = ''; bytes.forEach(b => { raw += String.fromCharCode(b) })
    return `data:audio/wav;base64,${btoa(raw)}`
  })()

  // The CRM only plays https links, so the sample tone gets one and the player receives the sound itself.
  const recordingUrl = `${API}/recording.wav`
  if (window.HTMLMediaElement) {
    const set = Element.prototype.setAttribute
    HTMLMediaElement.prototype.setAttribute = function (name, value) { set.call(this, name, name === 'src' && value === recordingUrl ? recording : value) }
  }

  const total = j => (j.finance_items || []).reduce((sum, i) => sum + (i.lineTotalCents ?? Math.round((i.amount || 0) * 100)), 0)
  const paidOf = j => (j.payments || []).filter(p => p.status === 'succeeded').reduce((sum, p) => sum + Math.round(p.amount * 100), 0)
  const settle = j => { const t = total(j); if (j.finance_items?.length) j.invoice = t / 100; j.recorded_payment_cents = String(paidOf(j)); j.paid = t > 0 && paidOf(j) >= t; return j }
  const partsOf = j => (receipts[j.id] || []).filter(r => r.status === 'confirmed').reduce((n, r) => n + (r.data?.expenseCents ?? r.data?.totalCents ?? 0), 0)
  const listRow = j => { const row = clone(j); for (const key of ['finance_items', 'payments', 'model_photo_attachments', 'details', 'job_text']) delete row[key]; return row }
  const inMonth = month => jobs.filter(j => j.service_date.slice(0, 7) === month)
  const months = [today.slice(0, 7), day(-31).slice(0, 7), day(-62).slice(0, 7)].filter((m, i, all) => all.indexOf(m) === i)
  const report = (month, index) => {
    const days = [], pattern = [['Phone', 2, 3], ['Website', 1, 4], ['Google', 1, 5]]
    const last = index ? 28 : Number(today.slice(8))
    for (let d = 1; d <= last; d++) for (const [source, count, every] of pattern) if ((d * 7 + every * (index + 2)) % (every + 1) < 2) days.push({ day: d, source, count: count - (d % 3 === 0 && count > 1 ? 1 : 0) })
    const received = [684200, 731500, 598000][index], receivedParts = [168450, 190200, 143300][index], receivedFees = [5230, 6110, 4480][index]
    return { month, orders: days.reduce((n, d) => n + d.count, 0), gross: received, parts: receivedParts, fees: receivedFees, net: received - receivedParts - receivedFees, withoutReceipts: index ? 0 : 1, days, received, receivedParts, receivedFees, receivedNet: received - receivedParts - receivedFees, undatedPayments: 0 }
  }
  const orderLine = j => ({ id: j.id, customer: j.customer, appliance: j.appliance, service_date: j.service_date, status: j.status })

  const fail = (message, status = 400, code) => { throw Object.assign(new Error(message), { status, code }) }
  const find = id => jobs.find(j => j.id === id) || fail('Job not found', 404)
  const routes = [
    ['GET', '/api/auth/me', () => user],
    ['POST', '/api/auth/(heartbeat|offline|google)', () => ({ ok: true, token: 'demo', user })],
    ['POST', '/api/auth/login', () => ({ token: 'demo', user })],
    ['POST', '/api/auth/register', (_, b) => ({ pendingApproval: true, email: b.email, message: 'Wait for the owner to approve you.' })],
    ['POST', '/api/auth/request-sms-login', () => ({ requiresTwoFactor: true, challengeId: 'demo', maskedPhone: '(***) ***-**21', expiresInSeconds: 300 })],
    ['POST', '/api/auth/verify-sms', () => ({ token: 'demo', user })],
    ['GET', '/api/jobs', () => jobs.map(listRow)],
    ['POST', '/api/jobs', (_, b) => {
      const same = jobs.find(j => j.id !== b.id && j.service_date === b.service_date && !['complete', 'canceled'].includes(j.status) && j.service_window.split('; ').some(w => (b.service_window || '').split('; ').includes(w)))
      if (same && !b.allow_overlap) { if (!drafts.some(d => d.id === b.id)) drafts.unshift({ ...b }); fail('This time is already booked', 409, 'BOOKING_CONFLICT_DRAFT_SAVED') }
      const row = { ...job(b.id, 'nora', 0, b.service_window, b.status || 'scheduled', b.appliance, b.issue), ...b, finance_items: b.finance_items || [], payments: b.payments || [], created_at: new Date().toISOString() }
      delete row.allow_overlap
      jobs.push(row); const i = drafts.findIndex(d => d.id === b.id); if (i >= 0) drafts.splice(i, 1)
      return row
    }],
    ['GET', '/api/job-drafts', () => drafts],
    ['GET', '/api/jobs/([^/]+)', id => find(id)],
    ['PATCH', '/api/jobs/([^/]+)', (id, b) => { const j = find(id); Object.assign(j, b); if (b.created_by_user_id !== undefined) { const u = users.find(x => x.user_id === b.created_by_user_id); j.technician_name = u?.name || null; j.technician_email = u?.email || null } return settle(j) }],
    ['DELETE', '/api/jobs/([^/]+)', id => { jobs.splice(jobs.indexOf(find(id)), 1); return { ok: true } }],
    ['POST', '/api/jobs/([^/]+)/invoice/email', id => ({ ok: true, email: find(id).email })],
    ['POST', '/api/jobs/([^/]+)/payments/offline', (id, b) => {
      const j = find(id), names = { cash: 'Cash', check: 'Check', zelle: 'Zelle', venmo: 'Venmo', cash_app: 'Cash App', bank_transfer: 'Bank transfer', credit_offline: 'Credit offline', debit_offline: 'Debit offline', other: 'Other' }
      j.payments.push({ id: uid(), amount: b.amountCents / 100, method: names[b.method] || b.method, reference: b.reference, note: b.note, createdAt: `${b.paymentDate}T12:00:00-05:00`, source: 'offline', status: 'succeeded' })
      return settle(j)
    }],
    ['POST', '/api/jobs/([^/]+)/payments/([^/]+)/void', (id, b, _q, pid) => { const j = find(id), p = j.payments.find(x => x.id === pid) || fail('Payment not found', 404); p.status = 'voided'; p.voidedAt = new Date().toISOString(); p.voidReason = b.reason; return settle(j) }],
    ['GET', '/api/jobs/([^/]+)/attachments', id => ({ attachments: files.filter(f => f.job_id === id && !f.hidden_at), archivedAttachments: files.filter(f => f.job_id === id && f.hidden_at) })],
    ['POST', '/api/jobs/([^/]+)/attachments/uploads', (id, b) => {
      const kind = b.mimeType.startsWith('image') ? 'image' : b.mimeType.startsWith('video') ? 'video' : 'document'
      const f = file(id, b.filename, kind, '#6f8296', { mime_type: b.mimeType, size_bytes: b.sizeBytes, upload_status: 'pending', created_at: new Date().toISOString() }); files.unshift(f)
      return { attachment: f, upload: { method: 'PUT', url: `${API}/upload/${f.id}`, expires_in_seconds: 600, headers: {} } }
    }],
    ['POST', '/api/jobs/([^/]+)/attachments/([^/]+)/complete', (_id, _b, _q, fid) => { const f = files.find(x => x.id === fid); f.upload_status = 'ready'; return { attachment: f } }],
    ['GET', '/api/jobs/([^/]+)/attachments/([^/]+)/url', (_id, _b, _q, fid) => ({ url: files.find(x => x.id === fid).preview, expires_in_seconds: 600, variant: 'original' })],
    ['GET', '/api/jobs/([^/]+)/attachments/([^/]+)/download-url', () => fail('Files are not downloaded in the sample copy')],
    ['PATCH', '/api/jobs/([^/]+)/attachments/([^/]+)', (_id, b, _q, fid) => { const f = files.find(x => x.id === fid); f.display_name = b.display_name; return { attachment: f } }],
    ['DELETE', '/api/jobs/([^/]+)/attachments/([^/]+)', (_id, _b, _q, fid) => { const f = files.find(x => x.id === fid); f.hidden_at = new Date().toISOString(); return { attachment: f } }],
    ['GET', '/api/jobs/([^/]+)/receipts', id => ({ receipts: receipts[id] || [], aiEnabled: true })],
    ['POST', '/api/jobs/([^/]+)/receipts', (id, b) => { const r = { id: uid(), attachment_id: b.attachmentId, status: 'draft', data: { supplier: 'Marcone', date: today, currency: 'USD', items: [{ description: 'Door gasket', partNumber: 'DA97-13823A', amountCents: 6400, quantity: 1 }], subtotalCents: 6400, taxCents: 448, shippingCents: 0, totalCents: 6848 }, created_at: new Date().toISOString(), confirmed_at: null }; (receipts[id] ||= []).unshift(r); return { receipt: r } }],
    ['POST', '/api/jobs/([^/]+)/receipts/manual', (id, b) => { const cents = b.unitCostCents * b.quantity, r = { id: uid(), is_manual: true, attachment_id: b.attachmentId || null, status: 'confirmed', data: receiptData(b.paidPurchase?.supplier || 'Manual', b.name, b.partNumber, cents, { items: [{ description: b.name, partNumber: b.partNumber, amountCents: cents, quantity: b.quantity }], ...(b.paidPurchase ? { nestwisePaidReference: b.paidPurchase.reference, date: b.paidPurchase.date } : {}) }), created_at: new Date().toISOString(), confirmed_at: new Date().toISOString() }; (receipts[id] ||= []).unshift(r); return { receipt: r } }],
    ['POST', '/api/jobs/([^/]+)/receipts/([^/]+)/(confirm|void|restore|discard)', (id, b, _q, rid, what) => {
      const list = receipts[id] || [], r = list.find(x => x.id === rid) || fail('Receipt not found', 404)
      if (what === 'discard') { list.splice(list.indexOf(r), 1); return { ok: true } }
      if (what === 'confirm') { r.status = 'confirmed'; r.data = b.data; r.data.expenseCents ??= r.data.totalCents; r.confirmed_at = new Date().toISOString() }
      if (what === 'void') r.status = 'voided'
      if (what === 'restore') { r.history = [...(r.history || []), { status: 'voided', data: clone(r.data), restored_at: new Date().toISOString() }]; r.status = 'draft' }
      return { receipt: r }
    }],
    ['GET', '/api/jobs/([^/]+)/parts', () => ({ scan: null, parts: [], aiEnabled: true, suppliers: [{ supplier: 'reliable', status: 'CONNECTED', results: [] }, { supplier: 'marcone', status: 'CONNECTED', results: [] }] })],
    ['POST', '/api/jobs/([^/]+)/parts/scan', () => ({ identity: { brand: 'Samsung', model: 'RF28R7351SR', serial: '0B2X4BAN', applianceType: 'Refrigerator', confidence: 0.94, alternatives: [] } })],
    ['POST', '/api/jobs/([^/]+)/parts/models', (_id, b) => ({ supplier: 'reliable', truncated: false, models: [{ brand: b.brand, model: b.model, diagramUrl: 'https://reliableparts.net/' }] })],
    ['POST', '/api/jobs/([^/]+)/parts/search', (_id, b) => {
      const row = (supplier, cents, quantity) => ({ id: `${supplier}:DA97-22098A`, supplier, brand: 'Samsung', model: b.identity?.model || '', partNumber: 'DA97-22098A', description: 'Water inlet valve', unitCostCents: cents, currency: 'USD', availability: 'in_stock', quantity, warehouse: 'Indianapolis', productUrl: supplier === 'reliable' ? 'https://reliableparts.net/' : 'https://my.marcone.com/', evidenceUrl: '', compatibility: 'confirmed', replacedPartNumber: '', retrievedAt: new Date().toISOString() })
      return { id: uid(), identity: b.identity, query: b.query, intent: { canonicalPartType: 'valve', searchTerms: [] }, suppliers: [{ supplier: 'reliable', status: 'CONNECTED', results: [row('reliable', 4890, 12)] }, { supplier: 'marcone', status: 'CONNECTED', results: [row('marcone', 5215, 3)] }] }
    }],
    ['POST', '/api/jobs/([^/]+)/parts(/.*)?', (_id, b) => ({ part: { id: uid(), part_number: b.partNumber || 'DA97-22098A', description: 'Water inlet valve', quantity: b.quantity || 1, total_cost_cents: 4890, supplier: 'reliable' }, parts: [{ id: uid(), part_number: 'DA97-22098A', description: 'Water inlet valve', quantity: 1, total_cost_cents: 4890, supplier: 'reliable' }] })],
    ['GET', '/api/price-book', () => book],
    ['POST', '/api/price-book', (_, b) => { const row = { id: uid(), description: '', category: '', ...b }; book.push(row); return row }],
    ['(PATCH|PUT)', '/api/price-book/([^/]+)', (id, b) => Object.assign(book.find(x => x.id === id), b)],
    ['DELETE', '/api/price-book/([^/]+)', id => { const row = book.find(x => x.id === id); row.active = false; return row }],
    ['GET', '/api/approved-users', () => users],
    ['POST', '/api/approved-users', (_, b) => { let u = users.find(x => x.email === b.email); if (u) { u.approved = true; u.user_id ||= uid() } else { u = { user_id: uid(), role: 'technician', approved: true, ...b }; users.push(u) } return u }],
    ['DELETE', '/api/approved-users(/.*)?', (_x, b, q) => { const email = b?.email || q.get('email') || decodeURIComponent((_x || '').slice(1)); users = users.filter(u => u.email !== email); return { ok: true } }],
    ['GET', '/api/availability-blocks', () => blocks],
    ['POST', '/api/availability-blocks', (_, b) => { const made = b.all_day ? [{ id: uid(), blocked_date: b.blocked_date, all_day: true, service_window: null, reason: b.reason }] : b.service_windows.map(w => ({ id: uid(), blocked_date: b.blocked_date, all_day: false, service_window: w, reason: b.reason })); blocks = [...blocks, ...made]; return made }],
    ['DELETE', '/api/availability-blocks/([^/]+)', id => { blocks = blocks.filter(b => b.id !== id); return { ok: true } }],
    ['POST', '/api/push-tokens', () => ({ ok: true })],
    ['GET', '/api/stripe/diagnostics', () => ({ accountId: 'acct_demo', livemode: false, apiVersion: '2026-01-01' })],
    ['GET', '/api/nestwise/sync', () => ({ dispatch_state: 'enabled', capture_enabled: true, unprocessed: 0, pending: 0, failed: 0, review: 0, orders: [] })],
    ['GET', '/api/nestwise/history-preview', () => ({ dry_run: true, orders: [], next: null, sha256: '0'.repeat(64) })],
    ['GET', '/api/statistics', () => ({ reports: months.map(report), paymentDateReporting: true,
      orderStatuses: months.map(m => { const l = inMonth(m); return { month: m, total: l.length, completed: l.filter(j => j.status === 'complete').length, canceled: l.filter(j => j.status === 'canceled').length, active: l.filter(j => !['complete', 'canceled'].includes(j.status)).length } }),
      acquisition: { calls: [{ month: months[0], source: 'Phone Emily', total: 41, booked: 17, unbooked: 24, callbackrequested: 9, endedwithoutbooking: 15 }, { month: months[0], source: 'Website voice', total: 6, booked: 2, unbooked: 4, callbackrequested: 1, endedwithoutbooking: 3 }], orders: [['Website form', 9], ['Website voice', 2], ['Phone Emily', 17], ['Phone / manual', 14], ['Google', 9]].map(([source, orders]) => ({ month: months[0], source, orders })) } })],
    ['GET', '/api/statistics/orders', (_x, _b, q) => ({ orders: inMonth(q.get('month')).filter(j => { const s = q.get('status'); return s === 'all' || (s === 'active' ? !['complete', 'canceled'].includes(j.status) : j.status === s) }).map(orderLine) })],
    ['GET', '/api/statistics/missing-receipts', (_x, _b, q) => ({ month: q.get('month'), orders: inMonth(q.get('month')).filter(j => j.status === 'complete' && !partsOf(j)).map(orderLine) })],
    ['GET', '/api/statistics/part-purchases', (_x, _b, q) => ({ month: q.get('month'), purchases: [{ id: 'buy-1', jobId: 'D-4', date: day(-2), supplier: 'Reliable Parts', countedCents: 6840, receiptCents: 6840, items: [{ description: 'Heating element', partNumber: 'WP8544771', quantity: 1, amountCents: 6840 }] }, { id: 'buy-2', jobId: null, date: day(-18), supplier: 'Reliable Parts', countedCents: 27450, receiptCents: 27450, items: [{ description: 'Drain pump', partNumber: 'AHA75693424', quantity: 3, amountCents: 16200 }, { description: 'Water inlet valve', partNumber: 'DA97-22098A', quantity: 3, amountCents: 11250 }] }] })],
    ['GET', '/api/statistics/closed-order-profit', (_x, _b, q) => {
      const orders = inMonth(q.get('month')).filter(j => j.status === 'complete').map(j => ({ id: j.id, customer: j.customer, doneOn: j.service_date, noRecordedParts: !partsOf(j), invoiceCents: total(j), receivedCents: paidOf(j), partsCents: partsOf(j), profitCents: paidOf(j) - partsOf(j) }))
      const sum = k => orders.reduce((n, o) => n + o[k], 0)
      return { month: q.get('month'), orders, totals: { invoiceCents: sum('invoiceCents'), receivedCents: sum('receivedCents'), partsCents: sum('partsCents'), profitCents: sum('profitCents') } }
    }],
    ['GET', '/api/inventory/parts', () => ({ parts: parts.map(partRow) })],
    ['POST', '/api/inventory/parts', (_, b) => { const p = { ...b, lots: [], moves: [], created_at: new Date().toISOString() }; if (b.purchase) addLot(p, b.purchase); parts.push(p); return { part: partRow(p) } }],
    ['GET', '/api/inventory/parts/([^/]+)', id => { const p = parts.find(x => x.id === id); return { batches: p.lots.map(l => ({ id: l.id, supplier: l.supplier, purchase_date: l.purchase_date, quantity: l.quantity, remaining: l.remaining, remaining_cents: String(l.remaining_cents), total_cents: String(l.total) })), movements: p.moves } }],
    ['PUT', '/api/inventory/parts/([^/]+)', (id, b) => { const p = parts.find(x => x.id === id); for (const k of ['name', 'part_number', 'brand', 'location', 'models', 'notes', 'low_stock']) p[k] = b[k]; return { part: partRow(p) } }],
    ['POST', '/api/inventory/parts/([^/]+)/photo', () => ({ ok: true })],
    ['GET', '/api/inventory/parts/([^/]+)/photo', () => fail('No photo', 404)],
    ['GET', '/api/inventory/usage', (_x, _b, q) => ({ usage: usage.filter(u => u.job_id === q.get('jobId')) })],
    ['PUT', '/api/inventory/usage/([^/]+)/expense', (id, b) => { const u = usage.find(x => x.id === id); u.expense_cents = b.expenseCents; const r = receipts[u.job_id].find(x => x.inventory_usage_id === id); r.data.expenseCents = r.data.totalCents = b.expenseCents; return { ok: true } }],
    ['POST', '/api/inventory/movements', (_, b) => {
      const p = parts.find(x => x.id === b.partId)
      if (b.action === 'stock_in') { addLot(p, b); return { ok: true } }
      if (b.action === 'return') { const u = usage.find(x => x.id === b.usageId); u.returned_at = new Date().toISOString(); receipts[u.job_id].find(x => x.inventory_usage_id === u.id).status = 'voided'; p.lots.push({ id: uid(), supplier: 'Returned', purchase_date: today, quantity: u.quantity, remaining: u.quantity, total: u.purchase_cents, remaining_cents: u.purchase_cents }); return { ok: true } }
      const cost = take(p, b.quantity); p.moves.unshift({ id: uid(), kind: b.action, quantity: b.quantity, reason: b.reason || '', created_at: new Date().toISOString() })
      if (b.action === 'stock_out') { const u = { id: uid(), job_id: b.jobId, part_id: p.id, name: p.name, part_number: p.part_number, quantity: b.quantity, purchase_cents: cost, expense_cents: cost, returned_at: null }; usage.push(u); (receipts[b.jobId] ||= []).push(usageReceipt(b.jobId, u, 'Inventory')) }
      return { ok: true }
    }],
    ['POST', '/api/inventory/scan', () => ({ id: uid(), status: 'draft', data: { supplier: 'Marcone', invoiceNumber: 'M-55021', date: today, currency: 'USD', items: [{ description: 'Thermal fuse', partNumber: '3392519', brand: 'Whirlpool', quantity: 4, amountCents: 2480 }, { description: 'Bake element', partNumber: 'WB44T10010', brand: 'GE', quantity: 1, amountCents: 6760 }], subtotalCents: 9240, taxCents: 0, shippingCents: 0, totalCents: 9240 } })],
    ['POST', '/api/inventory/imports/([^/]+)/confirm', (_x, b) => { for (const l of b.lines) { let p = parts.find(x => x.part_number === l.partNumber); if (!p) { p = { id: uid(), name: l.name, part_number: l.partNumber, brand: l.brand, location: '', notes: '', models: '', low_stock: 1, lots: [], moves: [], created_at: new Date().toISOString() }; parts.push(p) } addLot(p, l) } return { ok: true } }],
    ['GET', '/api/receptionist/diagnostics', () => ({ schemaReady: true, environmentEnabled: true, retellConfigured: true, bookingEnabled: true, smsEnabled: false, recordingsEnabled: true, providerRecordingVerified: true, liveVerification: 'Passed', lastSignedCallAt: at(0, '08:12') })],
    ['GET', '/api/receptionist/settings', () => settings],
    ['PUT', '/api/receptionist/settings', (_, b) => settings = { ...b, indianapolisBoundary: b.indianapolisBoundary || undefined, revision: settings.revision + 1 }],
    ['GET', '/api/receptionist/stats', () => ({ total_calls: 186, booked_calls: 74, pending_callbacks: calls.filter(c => c.callback_status === 'pending' && c.support_category !== 'business_solicitation').length, priced_calls: 180, recorded_cost_cents: 6130, mean_call_median_latency_ms: 930 })],
    ['GET', '/api/receptionist/location-stats', (_x, _b, q) => ({ month: q.get('month'), total: 41, unknown: 0, cities: [['Carmel', 14, [['46032', 9], ['46033', 5]]], ['Fishers', 11, [['46037', 7], ['46038', 4]]], ['Noblesville', 7, [['46060', 4], ['46062', 3]]], ['Westfield', 5, [['46074', 5]]], ['Zionsville', 4, [['46077', 4]]]].map(([city, n, zips]) => ({ city, calls: n, zips: zips.map(([zip, c]) => ({ zip, calls: c })) })) })],
    ['GET', '/api/receptionist/calls', () => calls],
    ['GET', '/api/receptionist/abandoned', () => abandoned],
    ['GET', '/api/receptionist/calls/([^/]+)/recording', id => id === 'call-6' ? { available: false, reason: 'No recording: the call was too short.' } : { available: true, url: recordingUrl }],
    ['GET', '/api/receptionist/jobs/([^/]+)/recording', () => ({ available: true, url: recordingUrl })],
    ['GET', '/api/receptionist/calls/([^/]+)', id => [...calls, ...abandoned].find(c => c.id === id) || fail('Call not found', 404)],
    ['DELETE', '/api/receptionist/calls/([^/]+)', id => { calls = calls.filter(c => c.id !== id); abandoned = abandoned.filter(c => c.id !== id); return { deleted: true } }],
    ['GET', '/api/receptionist/callbacks/([^/]+)', id => ({ phone: [...calls, ...abandoned].find(c => c.id === id)?.caller_phone || '' })],
    ['PATCH', '/api/receptionist/callbacks/([^/]+)', id => { const c = [...calls, ...abandoned].find(x => x.id === id); c.callback_status = 'resolved'; abandoned = abandoned.filter(x => x.id !== id); return { ok: true } }],
    ['GET', '/api/receptionist/blocked-numbers', (_x, _b, q) => { const phone = q.get('phone'), rows = phone ? blocked.filter(b => b.phone === phone) : blocked; return { rows, history: phone ? rows[0]?.history || [] : [] } }],
    ['POST', '/api/receptionist/blocked-numbers', (_, b) => { const entry = { blocked: b.blocked, reason: b.reason, created_at: new Date().toISOString() }; let row = blocked.find(x => x.phone === b.phone); if (!row) { row = { phone: b.phone, history: [] }; blocked.unshift(row) } Object.assign(row, { blocked: b.blocked, reason: b.reason, updated_at: entry.created_at }); row.history.unshift(entry); return { ok: true } }],
    ['POST', '/api/receptionist/test-push', () => ({ status: 'accepted' })],
  ].map(([method, path, run]) => ({ method: new RegExp(`^(?:${method})$`), path: new RegExp(`^${path}$`), run }))

  const log = window.demoRequests = []
  const answer = async (method, address, body) => {
    const url = new URL(address)
    for (const route of routes) {
      const match = route.method.test(method) && url.pathname.match(route.path)
      if (!match) continue
      const args = match.slice(1).map(x => x === undefined ? x : decodeURIComponent(x))
      try { const value = route.run(args[0], body, url.searchParams, ...args.slice(1)); log.push(`${method} ${url.pathname} 200`); return [200, clone(value)] }
      catch (error) { log.push(`${method} ${url.pathname} ${error.status || 500} ${error.message}`); return [error.status || 500, { error: error.message, code: error.code }] }
    }
    log.push(`${method} ${url.pathname} 404 NO ROUTE`)
    return [404, { error: 'Not in the sample copy' }]
  }
  const realFetch = window.fetch?.bind(window)
  window.fetch = async (input, init = {}) => {
    const address = String(input?.url || input)
    if (address.startsWith(API)) {
      if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      let body = null
      if (typeof init.body === 'string') try { body = JSON.parse(init.body) } catch { body = null }
      const [status, value] = await answer(init.method || 'GET', address, body)
      return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
    }
    if (address.startsWith('data:')) return new Response(decodeURIComponent(address.slice(address.indexOf(',') + 1)), { headers: { 'Content-Type': address.slice(5, address.indexOf(',')) } })
    if (address.startsWith('blob:')) return realFetch(input, init)
    throw new TypeError('The sample copy works without the internet')
  }
  const RealXhr = window.XMLHttpRequest
  window.XMLHttpRequest = function () {
    const xhr = new RealXhr(), open = xhr.open.bind(xhr)
    xhr.open = (method, address, ...rest) => {
      if (!String(address).startsWith(`${API}/upload/`)) return open(method, address, ...rest)
      const id = String(address).split('/').pop()
      for (const name of ['setRequestHeader', 'abort']) xhr[name] = () => undefined
      Object.defineProperty(xhr, 'getResponseHeader', { value: () => null }); xhr.getAllResponseHeaders = () => ''
      xhr.send = data => {
        const f = files.find(x => x.id === id)
        if (data instanceof Blob && f.kind === 'image') f.preview = URL.createObjectURL(data)
        Object.defineProperty(xhr, 'status', { value: 200 })
        setTimeout(() => { xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 1 }); (xhr.onload || (() => undefined)).call(xhr, new Event('load')); xhr.dispatchEvent(new Event('load')) }, 400)
      }
    }
    return xhr
  }
  // The sample runs where browser questions, calls and texts are switched off, so a line at the bottom says what the CRM would do.
  let line, lineTimer
  const tell = (text, ms = 5000) => {
    line ||= Object.assign(document.createElement('div'), { role: 'status' })
    line.style.cssText = 'position:fixed;z-index:2147483000;left:50%;bottom:84px;transform:translateX(-50%);width:max-content;max-width:min(440px,calc(100vw - 24px));padding:11px 16px;border-radius:12px;background:#11233d;color:#fff;font:500 15px/1.4 Onest,system-ui,sans-serif;box-shadow:0 8px 26px #11233d40;pointer-events:none'
    line.textContent = text
    // A dialog covers the page, so the line goes inside the newest one.
    const dialogs = document.querySelectorAll('dialog[open]')
    ;(dialogs[dialogs.length - 1] || document.body).append(line)
    clearTimeout(lineTimer); lineTimer = setTimeout(() => line.remove(), ms)
  }
  window.confirm = question => { tell(`CRM спрашивает: «${question}» Копия отвечает «да».`); return true }
  document.addEventListener('click', event => {
    const href = event.target.closest?.('a[href]')?.getAttribute('href') || ''
    if (!/^(tel|sms):/.test(href)) return
    event.preventDefault()
    const number = decodeURIComponent(href.split(/[?:]/)[1] || '')
    tell(href.startsWith('tel') ? `С телефона это звонок на ${number}.` : `С телефона здесь откроется СМС на ${number}.`)
  })
  const inPhone = location.hash === '#phone'
  document.addEventListener('DOMContentLoaded', () => {
    if (inPhone) return
    tell('Копия для пробы. Клиенты и суммы выдуманы, ничего не отправляется и не списывается.', 7000)
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Вид с телефона' })
    button.style.cssText = 'position:fixed;z-index:60;right:16px;bottom:16px;min-height:44px;padding:0 16px;border:0;border-radius:22px;background:#11233d;color:#fff;font:600 15px Onest,system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 20px #11233d40'
    const wide = matchMedia('(min-width: 861px)'), show = () => { button.style.display = wide.matches ? '' : 'none' }
    wide.addEventListener?.('change', show); show()
    let phone = null
    button.onclick = () => {
      if (phone) { phone.remove(); phone = null; button.textContent = 'Вид с телефона'; return }
      phone = document.createElement('div')
      phone.style.cssText = 'position:fixed;inset:0;z-index:55;display:grid;place-items:center;background:#0e1b2ed9'
      const frame = Object.assign(document.createElement('iframe'), { src: './index.html#phone', title: 'CRM on a phone' })
      frame.style.cssText = 'width:390px;height:min(844px,calc(100vh - 32px));border:0;border-radius:28px;background:#fff'
      phone.append(frame); document.body.append(phone); button.textContent = 'Вид с компьютера'
    }
    document.body.append(button)
  })

  // Drive time without a real position: 22 minutes.
  try { Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: done => done({ coords: { latitude: 39.97, longitude: -86.12, accuracy: 20 }, timestamp: Date.now() }) } }) } catch { /* keep the browser's own */ }
  window.google ||= { maps: { importLibrary: async () => ({ Route: { computeRoutes: async () => ({ routes: [{ durationMillis: 22 * 60000 }] }) } }) } }
  try { localStorage.setItem('alex-crm-auth', JSON.stringify({ token: 'demo', user })); localStorage.removeItem('alex-jobs') } catch { /* storage is off */ }
})()
