import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Copy, Link2, Mail, MessageSquare, RefreshCw } from 'lucide-react'
import {
  signatureHeight, signaturePath, signatureWidth, usd, type InvoicePaymentLink, type PublicInvoiceStatus,
} from '../shared/onlineInvoice'
import { cancelPaymentLink, createPaymentLink, emailPaymentLink, fetchPaymentLink } from './api'
import { PaymentAmountFields } from './PaymentAmountFields'
import './OnlinePaymentLink.css'

const SmsComposer = registerPlugin<{ open(options: { phone: string; body: string }): Promise<void> }>('SmsComposer')

const statusText: Record<PublicInvoiceStatus, string> = {
  payable: 'Waiting for payment',
  processing: 'Bank is confirming the payment',
  paid: 'Paid',
  nothing_due: 'Nothing left to pay',
  replaced: 'Replaced',
  expired: 'Expired',
  canceled: 'Order canceled',
}

const when = (value: string) => new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function paymentText(customer: string, link: InvoicePaymentLink) {
  const firstName = customer.trim().split(/\s+/)[0] || 'Hello'
  return `${firstName}, your invoice #${link.invoiceNumber} from Alex Appliance Repair is ready. You can pay ${usd(link.dueCents)} securely by card here:\n${link.url}`
}

export function OnlinePaymentLink({
  jobId, token, customer, phone, email, totalCents, paidCents, balanceCents, items, recordedIntents, disabled, onPaid,
}: {
  jobId: string
  token?: string
  customer: string
  phone: string
  email: string
  totalCents: number
  paidCents: number
  balanceCents: number
  items: { id: string; label: string; cents: number }[]
  recordedIntents: string
  disabled?: boolean
  onPaid: () => void
}) {
  const [enabled, setEnabled] = useState(false)
  const [link, setLink] = useState<InvoicePaymentLink | null>(null)
  const [dialog, setDialog] = useState(false)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const running = useRef(false)
  const reported = useRef('')
  const paidCallback = useRef(onPaid)
  useEffect(() => { paidCallback.current = onPaid })

  const accept = useCallback((next: InvoicePaymentLink | null) => {
    setLink(next)
    // The payment is already in the order on the server; bring it to this screen once.
    if (next?.status === 'paid' && !next.needsReview && reported.current !== next.id) {
      reported.current = next.id
      paidCallback.current()
    }
  }, [])

  useEffect(() => {
    let current = true
    fetchPaymentLink(jobId, token).then((result) => {
      if (!current) return
      setEnabled(result.enabled)
      // Opening a paid order must not reload it again and again.
      if (result.link?.paymentIntentId && recordedIntents.split(' ').includes(result.link.paymentIntentId)) reported.current = result.link.id
      accept(result.link)
    }).catch(() => undefined)
    return () => { current = false }
  }, [jobId, token, recordedIntents, accept])

  if (!enabled) return null

  const cents = /^\d+(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : NaN
  const valid = Number.isSafeInteger(cents) && cents >= 50 && cents <= balanceCents
  const open = link && ['payable', 'processing'].includes(link.status)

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

  async function prepare() {
    // A full balance follows later changes of the order; a deposit stays as typed.
    const result = await createPaymentLink(jobId, cents === balanceCents ? null : cents, token)
    if (!result.link) throw new Error('The payment link was not created.')
    setLink(result.link)
    return result.link
  }

  const byEmail = () => run(async () => {
    if (!email) throw new Error('Add the client email in Details first.')
    if (!window.confirm(`Send the invoice with a ${usd(cents)} payment link to ${email}?`)) return ''
    await prepare()
    const result = await emailPaymentLink(jobId, token)
    setLink(result.link)
    setDialog(false)
    return `Sent to ${result.email}.`
  })

  const byText = () => run(async () => {
    const digits = phone.trim().replace(/[\s().-]/g, '')
    if (!/^\+?\d{10,15}$/.test(digits)) throw new Error('Client phone number is missing.')
    const text = paymentText(customer, await prepare())
    if (Capacitor.isNativePlatform()) {
      if (!Capacitor.isPluginAvailable('SmsComposer')) throw new Error('Update the Android app to open the SMS composer.')
      await SmsComposer.open({ phone: digits, body: text })
      setDialog(false)
      return 'Message prepared. Press Send in your messages app.'
    }
    await navigator.clipboard.writeText(text)
    setDialog(false)
    return 'Message copied, not sent. Paste it into a text to the client.'
  })

  const copy = () => run(async () => {
    const ready = dialog ? await prepare() : link!
    await navigator.clipboard.writeText(ready.url)
    setDialog(false)
    return 'Link copied.'
  })

  const refresh = () => run(async () => {
    accept((await fetchPaymentLink(jobId, token)).link)
    return ''
  })

  const remove = () => run(async () => {
    if (!window.confirm('Turn off this payment link? The client will no longer be able to pay with it.')) return ''
    setLink((await cancelPaymentLink(jobId, token)).link)
    return 'Payment link turned off.'
  })

  return <>
    <button className="primary-action wide" type="button" disabled={disabled || busy || balanceCents < 50} onClick={() => {
      setAmount(((link && open && link.requestedCents ? link.dueCents : balanceCents) / 100).toFixed(2))
      setProblem('')
      setNotice('')
      setDialog(true)
    }}>
      <Link2 size={18} />
      Online payment link
    </button>

    {link ? <section className={`online-link ${link.status}`} aria-label="Online payment link">
      <div className="online-link-heading">
        <strong>{usd(link.payment?.amountCents ?? link.dueCents)}</strong>
        <span className="online-link-status">{statusText[link.status]}</span>
      </div>
      <small>
        {link.payment
          ? `Paid ${when(link.payment.paidAt)}${link.payment.cardBrand ? ` · ${link.payment.cardBrand}` : ''}`
          : [link.emailedAt ? `Emailed ${when(link.emailedAt)}` : `Created ${when(link.createdAt)}`, link.viewedAt ? `opened ${when(link.viewedAt)}` : 'not opened yet'].join(' · ')}
      </small>
      {link.needsReview ? <p role="alert" className="form-error">
        Stripe has this money, but the order changed while the client was paying. Compare the order with Stripe before ordering parts.
      </p> : null}
      {link.signature ? <figure className="online-link-signature">
        <svg viewBox={`0 0 ${signatureWidth} ${signatureHeight}`} role="img" aria-label={`Signature of ${link.signature.signerName}`}>
          <path d={signaturePath(link.signature.strokes)} />
        </svg>
        <figcaption>Signed by {link.signature.signerName}, {when(link.signature.signedAt)}</figcaption>
      </figure> : null}
      {open ? <div className="online-link-actions">
        <button type="button" className="mini-action" disabled={busy} onClick={copy}><Copy size={16} />Copy link</button>
        <button type="button" className="mini-action" disabled={busy} onClick={refresh}><RefreshCw size={16} />Check</button>
        <button type="button" className="mini-action danger" disabled={busy} onClick={remove}>Turn off</button>
      </div> : null}
    </section> : null}
    {!dialog && notice ? <p role="status">{notice}</p> : null}
    {!dialog && problem ? <p role="alert" className="form-error">{problem}</p> : null}

    {dialog ? createPortal(
      <div className="modal-backdrop" data-disable-swipe-back>
        <section className="payment-modal tap-payment-dialog" role="dialog" aria-modal="true" aria-labelledby="online-link-title">
          <h3 id="online-link-title">Online payment link</h3>
          <PaymentAmountFields totalCents={totalCents} paidCents={paidCents} balanceCents={balanceCents} items={items} amount={amount} onAmountChange={setAmount} disabled={busy} />
          {!valid && amount ? <p role="alert" className="form-error">Enter $0.50 or more, up to {usd(balanceCents)}.</p> : null}
          {open && valid && cents !== link.dueCents ? <p className="online-link-hint">The earlier {usd(link.dueCents)} link will stop working.</p> : null}
          {problem ? <p role="alert" className="form-error">{problem}</p> : null}
          <div className="online-link-send">
            <button type="button" className="primary-action" disabled={!valid || busy} onClick={byText}><MessageSquare size={18} />Text message</button>
            <button type="button" className="primary-action" disabled={!valid || busy} onClick={byEmail}><Mail size={18} />Email invoice</button>
            <button type="button" className="back-button" disabled={!valid || busy} onClick={copy}><Copy size={18} />Copy link</button>
            <button type="button" className="back-button" disabled={busy} onClick={() => setDialog(false)}>Cancel</button>
          </div>
        </section>
      </div>, document.body) : null}
  </>
}
