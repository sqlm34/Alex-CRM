import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { ChevronDown, ChevronLeft, Copy, FileText, Mail, MessageSquare, RefreshCw, Send } from 'lucide-react'
import {
  invoiceDay, minimumOnlineCents, signatureHeight, signaturePath, signatureWidth, usd,
  type InvoicePaymentLink, type PublicInvoiceStatus,
} from '../shared/onlineInvoice'
import { PaymentAmountFields } from './PaymentAmountFields'
import type { StaffInvoiceState } from './useStaffInvoice'
import './InvoiceScreen.css'

const SmsComposer = registerPlugin<{ open(options: { phone: string; body: string }): Promise<void> }>('SmsComposer')

const statusText: Record<PublicInvoiceStatus, string> = {
  payable: 'Waiting for payment',
  processing: 'Bank is confirming',
  paid: 'Paid',
  nothing_due: 'Nothing left to pay',
  replaced: 'Replaced',
  expired: 'Expired',
  canceled: 'Order canceled',
}

const when = (value: string) => new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const brand = (value: string) => value.length <= 4 && value !== 'visa' ? value.toUpperCase() : value[0].toUpperCase() + value.slice(1)
const isOpen = (link: InvoicePaymentLink | null) => Boolean(link && ['payable', 'processing'].includes(link.status))
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Indiana/Indianapolis' })

function paymentText(customer: string, link: InvoicePaymentLink) {
  const firstName = customer.trim().split(/\s+/)[0] || 'Hello'
  return `${firstName}, your invoice #${link.invoiceNumber} from Alex Appliance Repair is ready. You can pay ${usd(link.dueCents)} securely by card here:\n${link.url}`
}

export function InvoiceLinkStatus({ link, children }: { link: InvoicePaymentLink; children?: ReactNode }) {
  return <section className={`online-link ${link.status}`} aria-label="Online payment">
    <div className="online-link-heading">
      <strong>{usd(link.payment?.amountCents ?? link.dueCents)}</strong>
      <span className="online-link-status">{statusText[link.status]}</span>
    </div>
    <small>
      {link.payment
        ? `Paid online ${when(link.payment.paidAt)}${link.payment.cardBrand ? ` · ${brand(link.payment.cardBrand)}` : ''}`
        : [
            link.emailedAt ? `Emailed ${when(link.emailedAt)}` : `Link created ${when(link.createdAt)}`,
            link.viewedAt ? `opened ${when(link.viewedAt)}` : 'not opened yet',
          ].join(' · ')}
    </small>
    {link.needsReview ? <p role="alert" className="form-error">
      Stripe has this money, but the order changed while the client was paying. Compare the order with Stripe before ordering parts.
    </p> : null}
    {children}
  </section>
}

function Section({ title, open: initial = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial)
  return <section className="invoice-section">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={20} />{title}</button>
    {open ? <div>{children}</div> : null}
  </section>
}

export function InvoiceScreen({
  invoiceNumber, customer, address, phone, email, totalCents, paidCents, balanceCents, items, payments,
  invoice, backRef, onClose, onPreview, onEmailPaidInvoice, children,
}: {
  invoiceNumber: string
  customer: string
  address: string
  phone: string
  email: string
  totalCents: number
  paidCents: number
  balanceCents: number
  items: { id: string; label: string; cents: number }[]
  payments: { id: string; amount: string; method: string; date: string }[]
  invoice: StaffInvoiceState
  backRef: RefObject<(() => boolean) | null>
  onClose: () => void
  onPreview: () => void
  onEmailPaidInvoice: () => void
  children: ReactNode
}) {
  const { dates, link } = invoice
  const [sheet, setSheet] = useState(false)
  const [editAmount, setEditAmount] = useState(false)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const running = useRef(false)
  const created = useRef(false)

  const payable = balanceCents >= minimumOnlineCents
  const cents = /^\d+(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : NaN
  const valid = Number.isSafeInteger(cents) && cents >= minimumOnlineCents && cents <= balanceCents
  const shown = dates || { invoiceDate: today(), dueDate: today() }

  async function run(action: () => Promise<string>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setNotice('')
    setProblem('')
    try {
      setNotice(await action())
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Something went wrong. Try again.')
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    // "Create Invoice" gives a new invoice today's dates, like Workiz.
    if (dates || created.current) return
    created.current = true
    invoice.saveDates({ invoiceDate: today(), dueDate: today() })
      .catch((error: unknown) => setProblem(error instanceof Error ? error.message : 'The invoice was not created.'))
  }, [dates, invoice])

  useEffect(() => {
    backRef.current = () => {
      if (!sheet) return false
      setSheet(false)
      return true
    }
    return () => { backRef.current = null }
  }, [backRef, sheet])

  const changeDate = (field: 'invoiceDate' | 'dueDate', value: string) => {
    if (!value) return
    const next = { ...shown, [field]: value }
    if (next.dueDate < next.invoiceDate) next[field === 'invoiceDate' ? 'dueDate' : 'invoiceDate'] = value
    void run(async () => {
      await invoice.saveDates(next)
      return ''
    })
  }

  const openSheet = () => {
    setAmount(((isOpen(link) && link!.requestedCents ? link!.dueCents : balanceCents) / 100).toFixed(2))
    setEditAmount(false)
    setNotice('')
    setProblem('')
    setSheet(true)
  }

  // A full balance follows later changes of the order; a deposit stays as typed.
  const prepare = () => invoice.prepareLink(cents === balanceCents ? null : cents)

  const byText = () => run(async () => {
    const digits = phone.trim().replace(/[\s().-]/g, '')
    if (!/^\+?\d{10,15}$/.test(digits)) throw new Error('Client phone number is missing.')
    const text = paymentText(customer, await prepare())
    if (Capacitor.isNativePlatform()) {
      if (!Capacitor.isPluginAvailable('SmsComposer')) throw new Error('Update the Android app to open the SMS composer.')
      await SmsComposer.open({ phone: digits, body: text })
      setSheet(false)
      return 'Message prepared. Press Send in your messages app.'
    }
    await navigator.clipboard.writeText(text)
    setSheet(false)
    return 'Message copied, not sent. Paste it into a text to the client.'
  })

  const byEmail = () => run(async () => {
    if (!email) throw new Error('Add the client email in Details first.')
    if (!payable) {
      setSheet(false)
      onEmailPaidInvoice()
      return ''
    }
    await prepare()
    const sentTo = await invoice.sendEmail()
    setSheet(false)
    return `Invoice sent to ${sentTo}.`
  })

  const copy = (makeLink: boolean) => run(async () => {
    const ready = makeLink ? await prepare() : link!
    await navigator.clipboard.writeText(ready.url)
    setSheet(false)
    return 'Payment link copied.'
  })

  const turnOff = () => run(async () => {
    if (!window.confirm('Turn off this payment link? The client will no longer be able to pay with it.')) return ''
    await invoice.turnOff()
    return 'Payment link turned off.'
  })

  return createPortal(<div className="invoice-screen" data-disable-swipe-back role="dialog" aria-modal="true" aria-label={`Invoice #${invoiceNumber}`}>
    <header className="invoice-screen-top">
      <button type="button" aria-label="Back to the job" onClick={onClose}><ChevronLeft size={28} /></button>
      <h2>Invoice #{invoiceNumber}</h2>
      <button type="button" aria-label="Preview printed invoice" title="Preview printed invoice" onClick={onPreview}><FileText size={24} /></button>
    </header>

    <div className="invoice-screen-body">
      <section className="invoice-screen-card">
        <h3>{customer}</h3>
        <p>{address}</p>
        <dl>
          <div><dt>Total</dt><dd>{usd(totalCents)}</dd></div>
          <div><dt>Due</dt><dd>{usd(balanceCents)}</dd></div>
          {([['Invoice date', 'invoiceDate'], ['Due on', 'dueDate']] as const).map(([label, field]) => <div key={field}>
            <dt>{label}</dt>
            <dd><label className="invoice-date">
              <span>{invoiceDay(shown[field])}</span>
              <input type="date" aria-label={label} value={shown[field]} disabled={busy} onChange={event => changeDate(field, event.target.value)} />
            </label></dd>
          </div>)}
        </dl>
        <button type="button" className="primary-action wide create-invoice" disabled={busy} onClick={openSheet}><Send size={20} />Send invoice</button>
        {!sheet && notice ? <p role="status">{notice}</p> : null}
        {!sheet && problem ? <p role="alert" className="form-error">{problem}</p> : null}
      </section>

      {link ? <InvoiceLinkStatus link={link}>
        {isOpen(link) ? <div className="online-link-actions">
          <button type="button" className="mini-action" disabled={busy} onClick={() => void copy(false)}><Copy size={16} />Copy link</button>
          <button type="button" className="mini-action" disabled={busy} onClick={() => void run(async () => { await invoice.refresh(); return '' })}><RefreshCw size={16} />Check</button>
          <button type="button" className="mini-action danger" disabled={busy} onClick={() => void turnOff()}>Turn off</button>
        </div> : null}
      </InvoiceLinkStatus> : null}

      {children}

      <Section title={`Payments (${payments.length})`} open={payments.length > 0}>
        {payments.length ? <ul className="invoice-payments">{payments.map(payment => <li key={payment.id}>
          <div><strong>{payment.amount}</strong><span>{payment.method}</span></div><small>{payment.date}</small>
        </li>)}</ul> : <p>No payments yet.</p>}
      </Section>
      <Section title={`Signatures (${link?.signature ? 1 : 0})`} open={Boolean(link?.signature)}>
        {link?.signature ? <figure className="online-link-signature">
          <svg viewBox={`0 0 ${signatureWidth} ${signatureHeight}`} role="img" aria-label={`Signature of ${link.signature.signerName}`}>
            <path d={signaturePath(link.signature.strokes)} />
          </svg>
          <figcaption>{link.signature.signerName}, {usd(link.signature.amountCents)}, {when(link.signature.signedAt)}</figcaption>
        </figure> : <p>The client signs when paying online.</p>}
      </Section>
    </div>

    {sheet ? <div className="invoice-sheet-backdrop" onClick={event => { if (event.target === event.currentTarget && !busy) setSheet(false) }}>
      <section className="invoice-send-sheet" role="dialog" aria-modal="true" aria-labelledby="send-invoice-title">
        <h3 id="send-invoice-title">Send invoice</h3>
        {payable ? <>
          <div className="invoice-send-amount">
            <span>Client pays online</span><strong>{valid ? usd(cents) : '-'}</strong>
            <button type="button" className="mini-action" disabled={busy} aria-expanded={editAmount} onClick={() => setEditAmount(!editAmount)}>{editAmount ? 'Done' : 'Change'}</button>
          </div>
          {editAmount ? <PaymentAmountFields totalCents={totalCents} paidCents={paidCents} balanceCents={balanceCents} items={items} amount={amount} onAmountChange={setAmount} disabled={busy} /> : null}
          {!valid ? <p role="alert" className="form-error">Enter $0.50 or more, up to {usd(balanceCents)}.</p> : null}
          {isOpen(link) && valid && cents !== link!.dueCents ? <p className="online-link-hint">The earlier {usd(link!.dueCents)} link will stop working.</p> : null}
        </> : <p>This invoice has nothing left to pay, so it goes without a payment link.</p>}
        {problem ? <p role="alert" className="form-error">{problem}</p> : null}
        <button type="button" className="invoice-send-option" disabled={busy || !payable || !valid} onClick={() => void byText()}><MessageSquare size={22} /><span>Send text<small>{phone || 'No phone number'}</small></span></button>
        <button type="button" className="invoice-send-option" disabled={busy || (payable && !valid)} onClick={() => void byEmail()}><Mail size={22} /><span>Send email<small>{email || 'No email address'}</small></span></button>
        {payable ? <button type="button" className="invoice-send-option" disabled={busy || !valid} onClick={() => void copy(true)}><Copy size={22} /><span>Copy payment link</span></button> : null}
        <button type="button" className="back-button wide" disabled={busy} onClick={() => setSheet(false)}>Cancel</button>
      </section>
    </div> : null}
  </div>, document.body)
}
