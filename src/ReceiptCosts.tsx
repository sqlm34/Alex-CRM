import { useCallback, useEffect, useRef, useState } from 'react'
import { Calculator, Camera, FileImage, PackagePlus, Pencil, Plus, ReceiptText, Trash2, Upload } from 'lucide-react'
import { ExpenseCalculator } from './ExpenseCalculator'
import { InventoryJob } from './InventoryJob'
import { hasNativePartsPhoto, pickPartsPhoto } from './partsPhoto'
import { readLabelFile } from './readLabelFile'
import { ApiError, completeAttachmentUpload, createAttachmentUploadSession, deleteJobAttachment, fetchAttachmentViewUrl, fetchJobAttachments, receiptRequest, uploadAttachmentFile } from './api'
import type { JobAttachmentMetadata } from './api'
import { compatibleImageFile } from './heicImages'
import { resolveGalleryFileMimeType } from './attachmentUtils'
import { receiptCosts, receiptExpense, receiptMismatch, validateReceipt } from '../shared/receipts'
import { manualPartExpense } from '../shared/manualPartExpense'
import type { ReceiptData, ReceiptRecord } from '../shared/receipts'
import './ReceiptCosts.css'

const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
const receiptDate = (date: string) => date ? new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`)) : ''
const amountKeys = ['subtotalCents', 'taxCents', 'shippingCents', 'totalCents'] as const
const labels = { subtotalCents: 'Subtotal', taxCents: 'Tax', shippingCents: 'Shipping', totalCents: 'Total paid' }

function MoneyInput({ value, label, onChange }: { value: number | null; label: string; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : (value / 100).toFixed(2))
  const lastValue = useRef(value)
  useEffect(() => {
    if (lastValue.current !== value) setText(value === null ? '' : (value / 100).toFixed(2))
    lastValue.current = value
  }, [value])
  return <input aria-label={label} inputMode="decimal" value={text} maxLength={10} onChange={e => {
    const next = e.target.value
    if (!/^\d{0,7}(\.\d{0,2})?$/.test(next)) return
    setText(next)
    const [whole, fraction = ''] = next.split('.')
    const cents = next === '' || next === '.' ? null : Number(whole || 0) * 100 + Number(fraction.padEnd(2, '0'))
    lastValue.current = cents
    onChange(cents)
  }} />
}

type ManualDraft = { id: string; name: string; partNumber: string; quantity: string; unitCostCents: number | null; paidPurchase: boolean; supplier: string; reference: string; paidDate: string; photo: File | null; photoKey: string; photoPreview: string }

function PartThumbnail({ jobId, attachmentId, token, onOpen }: { jobId: string; attachmentId: string; token?: string; onOpen: () => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let active = true
    void fetchAttachmentViewUrl(jobId, attachmentId, token).then(photo => { if (active) setUrl(photo.url) }).catch(() => {})
    return () => { active = false }
  }, [jobId, attachmentId, token])
  return <button type="button" className="receipt-part-thumb" aria-label="View part photo" onClick={onOpen}>
    {url ? <img src={url} alt="" loading="lazy" onError={() => setUrl('')} /> : <FileImage size={20} />}
  </button>
}

export function ReceiptCosts({ jobId, token, invoiceTotalCents, paymentsCents, feesCents, onViewReceipt }: { jobId: string; token?: string; invoiceTotalCents: number; paymentsCents: number; feesCents: number; onViewReceipt: (attachment: JobAttachmentMetadata) => void }) {
  const [records, setRecords] = useState<ReceiptRecord[]>([])
  const [addOpen, setAddOpen] = useState(false)
  const [inventoryOpen, setInventoryOpen] = useState(false)
  const [manual, setManual] = useState<ManualDraft | null>(null)
  const [manualError, setManualError] = useState('')
  const manualPicker = useRef<HTMLInputElement>(null)
  const manualCamera = useRef<HTMLInputElement>(null)
  const uploadedPart = useRef<{ key: string; id: string } | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [syncError, setSyncError] = useState('')
  const [draft, setDraft] = useState<ReceiptRecord | null>(null)
  const [calculatorOpen, setCalculatorOpen] = useState(false)
  const [voidId, setVoidId] = useState('')
  const [removeRecord, setRemoveRecord] = useState<ReceiptRecord | null>(null)
  const [removePhoto, setRemovePhoto] = useState(true)
  const [acknowledged, setAcknowledged] = useState(false)
  const [confirmError, setConfirmError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const alive = useRef(true)
  const refreshVersion = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const data = await receiptRequest<{ receipts: ReceiptRecord[]; aiEnabled: boolean }>(jobId, token)
        if (!alive.current || version !== refreshVersion.current) return
        setRecords(data.receipts); setEnabled(data.aiEnabled); setLoaded(true); setSyncError('')
        return
      } catch (e) {
        if (!alive.current || version !== refreshVersion.current) return
        const transient = e instanceof TypeError || (e instanceof ApiError && [502, 503, 504].includes(e.status))
        if (!transient || attempt === 2) {
          setSyncError(transient ? 'Could not refresh receipts. Displayed totals may be out of date. Check your connection and reload receipts.' : e instanceof Error ? e.message : 'Unable to refresh receipts')
          return
        }
        await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)))
        if (!alive.current || version !== refreshVersion.current) return
      }
    }
  }, [jobId, token])
  useEffect(() => {
    const reload = () => { if (!lock.current) void refresh() }
    reload(); window.addEventListener('focus', reload); window.addEventListener('online', reload)
    return () => { window.removeEventListener('focus', reload); window.removeEventListener('online', reload) }
  }, [refresh])

  function acceptReceipt(receipt: ReceiptRecord) {
    refreshVersion.current++
    setRecords(current => [receipt, ...current.filter(r => r.id !== receipt.id)])
  }

  async function action(label: string, fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; refreshVersion.current++; setBusy(label); setError('')
    try { await fn() } catch (e) { if (alive.current) setError(e instanceof TypeError ? 'Connection interrupted. Reload receipts to check whether the operation completed before trying again.' : e instanceof Error ? e.message : 'Unable to process receipt') }
    finally { lock.current = false; if (alive.current) setBusy('') }
  }
  async function scan(attachmentId: string) {
    const result = await receiptRequest<{ receipt: ReceiptRecord }>(jobId, token, '', { attachmentId })
    if (!alive.current) return
    acceptReceipt(result.receipt)
    setDraft(result.receipt.status === 'draft' ? result.receipt : null); setAcknowledged(false); setConfirmError('')
    await refresh()
  }
  async function upload(original: File) {
    if (original.size > 10000000) throw new Error('Choose a receipt photo under 10 MB')
    // Materialize Android content-provider files before releasing the picker.
    const local = await readLabelFile(original, 'receipt')
    const file = await compatibleImageFile(new File([local], original.name || 'receipt.jpg', {
      type: resolveGalleryFileMimeType(original) || original.type,
      lastModified: original.lastModified,
    }))
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10000000) throw new Error('Choose a JPG, PNG, HEIC or WebP photo under 10 MB')
    if (!alive.current) return
    const session = await createAttachmentUploadSession(jobId, { filename: file.name, mimeType: file.type, sizeBytes: file.size, idempotencyKey: crypto.randomUUID() }, token)
    await uploadAttachmentFile(session.upload.url, file, { headers: session.upload.headers })
    await completeAttachmentUpload(jobId, session.attachment.id, token)
    await scan(session.attachment.id)
  }
  function picked(input: HTMLInputElement) {
    const file = input.files?.[0]
    if (!file) return
    void action('Uploading and reading receipt...', async () => {
      try { await upload(file) } finally { input.value = '' }
    })
  }
  function choosePhoto(source: 'camera' | 'gallery') {
    setAddOpen(false)
    if (!hasNativePartsPhoto()) {
      (source === 'camera' ? camera : picker).current?.click()
      return
    }
    void action('Reading receipt photo...', async () => {
      const photo = await pickPartsPhoto(source)
      if (!photo || !alive.current) return
      setBusy('Uploading and reading receipt...')
      await upload(new File([photo], photo.name.replace(/^label\./, 'receipt.'), { type: photo.type }))
    })
  }
  const photoPreview = manual?.photoPreview
  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview) }, [photoPreview])
  function openManual() {
    setAddOpen(false)
    setManualError('')
    uploadedPart.current = null
    setManual({ id: crypto.randomUUID(), name: '', partNumber: '', quantity: '1', unitCostCents: null, paidPurchase: false, supplier: '', reference: '', paidDate: '', photo: null, photoKey: '', photoPreview: '' })
  }
  async function setManualPhoto(original: File) {
    if (original.size > 10000000) throw new Error('Choose a part photo under 10 MB.')
    const local = await readLabelFile(original, 'label')
    const photo = await compatibleImageFile(new File([local], original.name || 'part.jpg', { type: resolveGalleryFileMimeType(original) || original.type }))
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || photo.size > 10000000) throw new Error('Choose a JPG, PNG, HEIC or WebP photo under 10 MB.')
    if (alive.current && manual) setManual({ ...manual, photo, photoKey: crypto.randomUUID(), photoPreview: URL.createObjectURL(photo) })
  }
  function chooseManualPhoto(source: 'camera' | 'gallery') {
    if (!hasNativePartsPhoto()) { (source === 'camera' ? manualCamera : manualPicker).current?.click(); return }
    void action('Reading part photo...', async () => {
      const photo = await pickPartsPhoto(source)
      if (photo && alive.current) await setManualPhoto(new File([photo], photo.name.replace(/^label\./, 'part.'), { type: photo.type }))
    })
  }
  function pickedManual(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (file) void action('Reading part photo...', () => setManualPhoto(file))
  }
  function saveManual() {
    if (!manual) return
    const payload = { requestId: manual.id, name: manual.name, partNumber: manual.partNumber, quantity: Number(manual.quantity), unitCostCents: manual.unitCostCents, ...(manual.paidPurchase ? { paidPurchase: { supplier: manual.supplier, reference: manual.reference, date: manual.paidDate } } : {}) }
    try { manualPartExpense(payload) } catch (e) { setManualError((e as Error).message); return }
    setManualError('')
    void action('Saving part expense...', async () => {
      let attachmentId: string | undefined
      if (manual.photo) {
        if (uploadedPart.current?.key === manual.photoKey) attachmentId = uploadedPart.current.id
        else {
          const photo = manual.photo
          const session = await createAttachmentUploadSession(jobId, { filename: photo.name, mimeType: photo.type, sizeBytes: photo.size, idempotencyKey: manual.photoKey }, token)
          if (session.attachment.upload_status !== 'ready') {
            await uploadAttachmentFile(session.upload.url, photo, { headers: session.upload.headers })
            await completeAttachmentUpload(jobId, session.attachment.id, token)
          }
          attachmentId = session.attachment.id
          uploadedPart.current = { key: manual.photoKey, id: attachmentId }
        }
      }
      const result = await receiptRequest<{ receipt: ReceiptRecord }>(jobId, token, '/manual', { ...payload, attachmentId })
      if (alive.current) { acceptReceipt(result.receipt); setManual(null) }
      await refresh()
      // Kept from the live bundle: the expense exists, so say plainly that it must not be entered twice.
      if (payload.paidPurchase && result.receipt?.data?.nestwisePaidReference !== payload.paidPurchase.reference.trim()) {
        throw new Error('Expense saved in CRM, but not marked paid for Nestwise. Do not enter it again.')
      }
    })
  }
  function viewPhoto(record: ReceiptRecord) {
    void action('Opening photo...', async () => {
      const result = await fetchJobAttachments(jobId, token)
      const photo = [...result.attachments, ...(result.archivedAttachments || [])].find(a => a.id === record.attachment_id && a.upload_status === 'ready')
      if (!photo) throw new Error('Photo is unavailable. Reload costs and try again.')
      if (alive.current) onViewReceipt(photo)
    })
  }
  function edit(data: ReceiptData) { if (draft) setDraft({ ...draft, data }); setAcknowledged(false); setConfirmError('') }
  const costs = receiptCosts(records)
  return <div className="receipt-costs">
    <div className="receipt-overview">
    {loaded ? <dl className="receipt-summary">
      <div><dt>Parts expenses</dt><dd>{money(costs)}</dd></div>
      <div><dt>Recorded payment fees</dt><dd>{money(feesCents)}</dd></div>
      <div><dt>Payments less recorded costs</dt><dd>{money(paymentsCents - costs - feesCents)}</dd></div>
      <div className="receipt-net-income"><dt>Net Income<small>Invoice total minus parts expenses</small></dt><dd>{money(invoiceTotalCents - costs)}</dd></div>
    </dl> : null}
    {!loaded && !error && !syncError ? <p role="status">Loading receipts...</p> : null}
    {loaded && !enabled ? <p role="status">AI scanning is not connected yet. OpenAI API configuration is required.</p> : null}
    {error ? <div><p className="receipt-error" role="alert">{error}</p><button className="secondary-action" disabled={!!busy} onClick={() => void action('Loading receipts...', refresh)}>Reload receipts</button></div> : null}
    {syncError && !error ? <div><p role="status">{syncError}</p><button className="secondary-action" disabled={!!busy} onClick={() => void action('Loading receipts...', refresh)}>Reload receipts</button></div> : null}
    <div className="receipt-add-controls">
      <button type="button" className="receipt-add-button" aria-label="Add receipt" title="Add receipt" aria-expanded={addOpen} disabled={!token || !!busy || !!manual || inventoryOpen} onClick={() => setAddOpen(value => !value)}><Plus size={26} /></button>
      {addOpen ? <div className="receipt-add-menu" role="group" aria-label="Add receipt options">
        <button type="button" disabled={!!busy} onClick={() => { setAddOpen(false); setInventoryOpen(true) }}><PackagePlus size={18} />Add from Inventory</button>
        <button type="button" disabled={!enabled || !!busy} onClick={() => choosePhoto('camera')}><Camera size={18} />Take photo</button>
        <button type="button" disabled={!enabled || !!busy} onClick={() => choosePhoto('gallery')}><Upload size={18} />Choose file</button>
        <button type="button" disabled={!!busy} onClick={openManual}><Pencil size={18} />Add part manually</button>
      </div> : null}
    </div>
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={e => picked(e.currentTarget)} />
    <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden onChange={e => picked(e.currentTarget)} />
    {busy ? <p role="status">{busy}</p> : null}
    </div>
    {manual ? <form className="receipt-review" onSubmit={e => { e.preventDefault(); saveManual() }}>
      <h4>Add part manually</h4>
      <fieldset disabled={!!busy}>
        <label>Part name<input autoFocus required maxLength={500} value={manual.name} onChange={e => setManual({ ...manual, name: e.target.value })} /></label>
        <label>Part number<input required maxLength={100} value={manual.partNumber} onChange={e => setManual({ ...manual, partNumber: e.target.value })} /></label>
        <div className="receipt-amounts">
          <label>Unit cost (USD)<MoneyInput label="Unit cost (USD)" value={manual.unitCostCents} onChange={unitCostCents => setManual({ ...manual, unitCostCents })} /></label>
          <label>Quantity<input required inputMode="numeric" type="number" min="1" max="100000" step="1" value={manual.quantity} onChange={e => setManual({ ...manual, quantity: e.target.value })} /></label>
        </div>
        <div className="receipt-actions">
          {manual.photo && photoPreview ? <img className="receipt-part-thumb" src={photoPreview} alt="Selected part photo" /> : null}
          <button type="button" className="secondary-action" onClick={() => chooseManualPhoto('gallery')}><FileImage size={16} />{manual.photo ? 'Change photo' : 'Add photo (optional)'}</button>
          <button type="button" className="secondary-action" onClick={() => chooseManualPhoto('camera')}><Camera size={16} />Take part photo</button>
          {manual.photo ? <button type="button" className="secondary-action" onClick={() => setManual({ ...manual, photo: null, photoKey: '', photoPreview: '' })}>Remove photo</button> : null}
        </div>
        <input ref={manualPicker} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden onChange={e => pickedManual(e.currentTarget)} />
        <input ref={manualCamera} type="file" accept="image/*" capture="environment" hidden onChange={e => pickedManual(e.currentTarget)} />
        <div className="receipt-manual-total"><span>Total parts expense</span><strong>{manual.unitCostCents !== null && /^\d+$/.test(manual.quantity) && Number(manual.quantity) >= 1 && Number(manual.quantity) <= 100000 ? money(manual.unitCostCents * Number(manual.quantity)) : 'Not entered'}</strong></div>
        <label className="receipt-check"><input type="checkbox" checked={manual.paidPurchase} onChange={e => setManual({ ...manual, paidPurchase: e.target.checked })} /> Already paid to the supplier (sync to Nestwise)</label>
        {manual.paidPurchase ? <>
          <label>Supplier<input required maxLength={200} value={manual.supplier} onChange={e => setManual({ ...manual, supplier: e.target.value })} /></label>
          <label>Supplier order or invoice number<input required maxLength={100} value={manual.reference} onChange={e => setManual({ ...manual, reference: e.target.value })} /></label>
          <label>Date paid<input required type="date" min="1900-01-01" max="2199-12-31" value={manual.paidDate} onChange={e => setManual({ ...manual, paidDate: e.target.value })} /></label>
          <small>Use the amount actually paid, including tax and delivery. Do not add an invoice already entered as a receipt.</small>
        </> : <small>Job cost only. No invoice or inventory movement.</small>}
        {manualError ? <p className="receipt-error" role="alert">{manualError}</p> : null}
        <div className="receipt-actions"><button className="primary-action" type="submit">Save part expense</button><button className="secondary-action" type="button" onClick={() => setManual(null)}>Cancel</button></div>
      </fieldset>
    </form> : null}
    {draft?.data ? <form key={draft.id} className="receipt-review" noValidate onSubmit={e => {
      e.preventDefault()
      const missing = []
      if (!draft.data!.supplier.trim()) missing.push('supplier')
      if (!draft.data!.date) missing.push('receipt date')
      if (draft.data!.currency !== 'USD') missing.push('currency (USD)')
      if (draft.data!.totalCents === null || draft.data!.totalCents <= 0) missing.push('total paid greater than $0.00')
      if (missing.length) { setConfirmError(`Complete these fields: ${missing.join(', ')}.`); return }
      try { validateReceipt(draft.data, true) } catch (error) { setConfirmError((error as Error).message); return }
      if (!acknowledged) { setConfirmError('Check "I checked the receipt and job expense" before confirming.'); return }
      setConfirmError('')
      void action('Saving expense...', async () => {
        const result = await receiptRequest<{ receipt: ReceiptRecord }>(jobId, token, `/${encodeURIComponent(draft.id)}/confirm`, { data: draft.data })
        if (alive.current) { acceptReceipt(result.receipt); setDraft(null) }
        await refresh()
      })
    }}>
      <h4>Review receipt</h4>
      <fieldset disabled={!!busy}>
        <label>Supplier<input required maxLength={200} value={draft.data.supplier} onChange={e => edit({ ...draft.data!, supplier: e.target.value })} /></label>
        <label>Receipt date<input required type="date" value={draft.data.date} onChange={e => edit({ ...draft.data!, date: e.target.value })} /></label>
        <label>Currency<select value={draft.data.currency} onChange={e => edit({ ...draft.data!, currency: e.target.value })}><option value={draft.data.currency}>{draft.data.currency || 'Unknown'}</option>{draft.data.currency !== 'USD' ? <option value="USD">USD</option> : null}</select></label>
        {draft.data.items.map((item, index) => <div className="receipt-item" key={index}>
          <label>Item {index + 1}<input value={item.description} maxLength={500} onChange={e => edit({ ...draft.data!, items: draft.data!.items.map((i, n) => n === index ? { ...i, description: e.target.value } : i) })} /></label>
          <label>Part number<input value={item.partNumber} maxLength={100} onChange={e => edit({ ...draft.data!, items: draft.data!.items.map((i, n) => n === index ? { ...i, partNumber: e.target.value } : i) })} /></label>
          <label>Line amount<MoneyInput label={`Item ${index + 1} amount`} value={item.amountCents} onChange={amountCents => edit({ ...draft.data!, expenseCents: undefined, items: draft.data!.items.map((i, n) => n === index ? { ...i, amountCents } : i) })} /></label>
          <label>Purchased quantity<input aria-label={`Item ${index + 1} purchased quantity`} type="number" min="1" max="100000" step="1" value={item.quantity ?? ''} placeholder="1" onChange={e => edit({ ...draft.data!, expenseCents: undefined, items: draft.data!.items.map((i, n) => n === index ? { ...i, quantity: e.target.value === '' ? null : Number(e.target.value), usedQuantity: undefined } : i) })} /></label>
          <label>Used in this job<input aria-label={`Item ${index + 1} used quantity`} type="number" min="0" max={item.quantity ?? 1} step="1" value={item.usedQuantity ?? item.quantity ?? 1} onChange={e => edit({ ...draft.data!, expenseCents: undefined, items: draft.data!.items.map((i, n) => n === index ? { ...i, usedQuantity: Number(e.target.value) } : i) })} /></label>
        </div>)}
        <div className="receipt-amounts">{amountKeys.map(key => <label key={key}>{labels[key]}<MoneyInput label={labels[key]} value={draft.data![key]} onChange={value => edit({ ...draft.data!, expenseCents: undefined, [key]: value })} /></label>)}</div>
        <div className="receipt-allocation">
          <label>Expense for this job<div className="receipt-calculator-input"><MoneyInput label="Expense for this job" value={receiptExpense(draft.data)} onChange={expenseCents => edit({ ...draft.data!, expenseCents })} /><button type="button" aria-label="Open expense calculator" title="Calculator" onClick={() => setCalculatorOpen(true)}><Calculator size={21} /></button></div></label>
          <span>{draft.data.expenseCents != null ? 'Manual amount' : 'Calculated amount'}</span>
          {draft.data.expenseCents != null ? <button type="button" className="secondary-action" onClick={() => edit({ ...draft.data!, expenseCents: undefined })}>Recalculate</button> : null}
        </div>
        {receiptMismatch(draft.data) ? <p role="alert">Subtotal, tax and shipping do not match the total. Check discounts and the original receipt.</p> : null}
        <label className="receipt-check"><input type="checkbox" checked={acknowledged} onChange={e => { setAcknowledged(e.target.checked); setConfirmError('') }} />I checked the receipt and job expense.</label>
        {confirmError ? <p className="receipt-error" role="alert">{confirmError}</p> : null}
        <div className="receipt-actions"><button className="primary-action" type="submit" disabled={!!busy}>Confirm expense</button><button className="secondary-action" type="button" onClick={() => setDraft(null)}>Close</button></div>
      </fieldset>
    </form> : null}
    {calculatorOpen && draft?.data ? <ExpenseCalculator value={receiptExpense(draft.data)} maximum={draft.data.totalCents} onClose={() => setCalculatorOpen(false)} onApply={expenseCents => { edit({ ...draft.data!, expenseCents }); setCalculatorOpen(false) }} /> : null}
    {token && <InventoryJob jobId={jobId} token={token} onChange={refresh} open={inventoryOpen} onClose={() => setInventoryOpen(false)} />}
    <div className="receipt-list">{records.filter(r => r.status !== 'processing' && !r.inventory_usage_id).map(r => <article key={r.id} className="receipt-entry">
      {r.is_manual ? <>
        <div className="receipt-entry-heading">
          <Pencil size={20} aria-hidden="true" />
          <strong className="receipt-supplier">{r.data?.items[0]?.description || 'Manual part'}</strong>
          <strong className="receipt-entry-price">{money(r.data ? receiptExpense(r.data) || 0 : 0)}</strong>
        </div>
        <small>{r.data?.items[0]?.partNumber} · {r.data?.items[0]?.quantity} × {money((r.data?.items[0]?.amountCents || 0) / (r.data?.items[0]?.quantity || 1))} · {r.status === 'voided' ? 'Voided manual expense' : 'Manual expense'}</small>
        {r.data?.nestwisePaidReference ? <small>Paid purchase · {r.data.supplier} · {r.data.nestwisePaidReference} · {receiptDate(r.data.date)}</small> : null}
        {r.attachment_id ? <PartThumbnail jobId={jobId} attachmentId={r.attachment_id} token={token} onOpen={() => viewPhoto(r)} /> : null}
        {r.status === 'confirmed' ? <div className="receipt-actions"><button type="button" className="secondary-action" disabled={!!busy} onClick={() => setVoidId(r.id)}>Void expense</button></div> : null}
      </> : <>
      <div className="receipt-entry-heading"><ReceiptText size={20} aria-hidden="true" /><strong className="receipt-supplier">{r.data?.supplier || 'Receipt'}</strong><strong className="receipt-entry-price">{r.data && receiptExpense(r.data) != null ? r.data.currency === 'USD' ? money(receiptExpense(r.data)!) : `${(receiptExpense(r.data)! / 100).toFixed(2)} ${r.data.currency || '(unknown currency)'}` : ''}</strong></div>
      {r.data?.expenseCents != null ? <small>Purchase total: {money(r.data.totalCents || 0)} · Job expense: {money(r.data.expenseCents)}</small> : null}
      <small>{receiptDate(r.data?.date || '')} · {r.status}</small>
      {r.history?.length ? <details><summary>Expense history ({r.history.length})</summary>{r.history.map((entry, index) => <p key={index}>Voided expense: {entry.data ? money(receiptExpense(entry.data) || 0) : ''}<br />Returned to review: {new Date(entry.restored_at).toLocaleString()}</p>)}</details> : null}
      <div className="receipt-actions">
        <button type="button" className="secondary-action" disabled={!!busy} onClick={() => void action('Opening receipt...', async () => {
          const result = await fetchJobAttachments(jobId, token)
          const photo = [...result.attachments, ...(result.archivedAttachments || [])].find(a => a.id === r.attachment_id && a.upload_status === 'ready')
          if (!photo) throw new Error('Receipt photo is unavailable. Reload receipts and try again.')
          if (alive.current) onViewReceipt(photo)
        })}><FileImage size={16} />View receipt</button>
        {r.status === 'draft' ? <button type="button" className="secondary-action" disabled={!!busy} onClick={() => { setDraft(structuredClone(r)); setAcknowledged(false); setConfirmError('') }}>Review</button> : null}
        {r.status === 'voided' ? <button type="button" className="secondary-action" disabled={!!busy} onClick={() => void action('Restoring receipt...', async () => {
          const result = await receiptRequest<{ receipt: ReceiptRecord }>(jobId, token, `/${encodeURIComponent(r.id)}/restore`, {})
          if (!alive.current) return
          acceptReceipt(result.receipt)
          setDraft(result.receipt); setAcknowledged(false); setConfirmError('')
          await refresh()
        })}>Restore to review</button> : null}
        {r.status === 'confirmed' ? <button type="button" className="secondary-action" disabled={!!busy} onClick={() => setVoidId(r.id)}>Void expense</button> : null}
        {['draft', 'failed', 'voided', 'confirmed'].includes(r.status) ? <button type="button" className="secondary-action" disabled={!!busy} onClick={() => { setRemoveRecord(r); setRemovePhoto(!r.confirmed_at && r.status !== 'confirmed') }}><Trash2 size={16} />Delete receipt</button> : null}
      </div>
      </>}
      {voidId === r.id ? <div><p>{r.is_manual ? 'Void this part expense? The record will remain in history.' : 'Void this expense? The receipt will remain in history.'}</p><button className="secondary-action" disabled={!!busy} onClick={() => void action('Voiding expense...', async () => { const result = await receiptRequest<{ receipt: ReceiptRecord }>(jobId, token, `/${r.id}/void`, {}); if (alive.current) { acceptReceipt(result.receipt); setVoidId('') } await refresh() })}>Confirm void</button><button className="secondary-action" onClick={() => setVoidId('')}>Keep expense</button></div> : null}
      {removeRecord?.id === r.id ? <div className="receipt-delete-confirmation">
        <p>{r.status === 'confirmed' ? 'Delete this receipt and cancel its parts expense? Net Income will be recalculated. The expense history and original photo will be retained.' : r.confirmed_at ? 'Remove this voided receipt from the list? The expense history and original photo will be retained.' : 'Delete this incorrect receipt scan?'}</p>
        {!r.confirmed_at && r.status !== 'confirmed' ? <label className="receipt-check"><input type="checkbox" checked={removePhoto} disabled={!!busy} onChange={e => setRemovePhoto(e.target.checked)} />Also hide the photo from Attachments (kept in history)</label> : null}
        <div className="receipt-actions"><button type="button" className="secondary-action" disabled={!!busy} onClick={() => void action('Deleting receipt...', async () => {
          try {
            if (r.status === 'confirmed') {
              const result = await receiptRequest<{ receipt: ReceiptRecord }>(jobId, token, `/${encodeURIComponent(r.id)}/void`, {})
              if (alive.current) acceptReceipt(result.receipt)
            }
            await receiptRequest(jobId, token, `/${encodeURIComponent(r.id)}/discard`, {})
            if (alive.current) setRecords(current => current.filter(record => record.id !== r.id))
          } catch (error) {
            await refresh()
            throw error
          }
          setRemoveRecord(null)
          if (draft?.id === r.id) setDraft(null)
          let photoError = false
          if (removePhoto && !r.confirmed_at && r.status !== 'confirmed') {
            try { await deleteJobAttachment(jobId, r.attachment_id, token) } catch { photoError = true }
          }
          await refresh()
          if (photoError) throw new Error('Receipt scan removed. The photo could not be removed; you can retry from Attachments.')
        })}>Confirm delete</button><button type="button" className="secondary-action" disabled={!!busy} onClick={() => setRemoveRecord(null)}>Keep receipt</button></div>
      </div> : null}
    </article>)}</div>
  </div>
}
