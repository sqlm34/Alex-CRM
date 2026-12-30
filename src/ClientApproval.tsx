import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { CalendarDays, Copy, MessageSquare, PenLine, X } from 'lucide-react'
import { approvalMoney, paymentPlan, signatureHeight, signaturePath, signatureWidth, type ApprovalItem, type DeclinedQuote, type JobApprovals, type PaymentPlan, type StaffApproval } from '../shared/clientApproval'
import { declineJobApproval, fetchJobApprovals, prepareJobApproval } from './api'
import { Sheet } from './crmUi'
import './ClientApproval.css'

const SmsComposer = registerPlugin<{ open(options: { phone: string; body: string }): Promise<void> }>('SmsComposer')
const when = (value: string) => new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const localDay = (value: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Indiana/Indianapolis' }).format(new Date(value))

type Line = { id: string; label: string; quantity?: number; lineTotalCents?: number }
type Work = { items: Line[]; totalCents: number; paidCents: number }
type Client = { id: string; customer: string; phone: string; date: string; status: string }
type Actions = {
  /** Saves the order's work lines the way Work and parts does. */
  saveItems: (items: Partial<Line>[]) => Promise<boolean>
  takePayment: () => void
  chooseDay: () => void
}

const isServiceCall = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase() === 'service call'
/** Only a first guess for the ticks; the technician sees and changes it before sending. */
const looksLikePart = (label: string) => !/\b(labou?r|service|diagnos\w*|install\w*|repair|trip|visit|work|cleaning)\b/i.test(label)
const cents = (line: Line) => line.lineTotalCents || 0

/** The client's signature under the diagnosis, the repair and its price, and the order of payments that follows from it. */
export function useClientApproval(client: Client, work: Work, token: string | undefined, ready: boolean, serviceCallCents: number, actions: Actions) {
  const [state, setState] = useState<{ jobId: string; value: JobApprovals | null; error: string }>({ jobId: '', value: null, error: '' })
  const [open, setOpen] = useState<'' | 'sign' | 'decline'>('')
  const run = useRef(0)
  const { id } = client
  const keep = useCallback((value: JobApprovals | null) => { run.current += 1; setState({ jobId: id, value, error: '' }) }, [id])
  const load = useCallback(async () => {
    const current = ++run.current
    try {
      const value = await fetchJobApprovals(id, token)
      if (run.current === current) setState({ jobId: id, value, error: '' })
    } catch (error) {
      if (run.current === current) setState(before => ({ jobId: id, value: before.jobId === id ? before.value : null, error: error instanceof Error ? error.message : 'Signatures did not load.' }))
    }
  }, [id, token])
  // Asked again when the work or its price changes: a signature belongs to one price.
  const workKey = JSON.stringify([work.totalCents, work.items.map(item => [item.label, item.quantity, item.lineTotalCents])])
  useEffect(() => { if (ready && token) void load() }, [load, ready, token, workKey])
  useEffect(() => () => { run.current += 1 }, [])

  const mine = state.jobId === id ? state : { value: null, error: '' }
  const value = mine.value
  const waiting = value?.open?.status === 'waiting'
  useEffect(() => {
    if (!waiting) return
    // While the client is signing, the order in front of the technician updates by itself.
    const look = () => { if (document.visibilityState === 'visible') void load() }
    const timer = window.setInterval(look, 6000)
    document.addEventListener('visibilitychange', look)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', look) }
  }, [load, waiting])

  /** Nothing to repair in this order: the visit alone. */
  const onlyVisit = work.items.length > 0 && work.items.every(item => isServiceCall(item.label))
  const canSign = work.totalCents > 0 && !onlyVisit
  const signed = value?.current ? value.signed[0]?.signed : undefined
  const left = Math.max(0, work.totalCents - work.paidCents)
  /** What the client agreed to pay today and has not paid yet. */
  const dueNow = signed ? Math.min(left, Math.max(0, signed.paidCents + signed.todayCents - work.paidCents)) : 0
  const partsPaid = Boolean(signed && signed.todayCents > 0 && dueNow === 0 && left > 0)
  /** The parts are paid and the visit is still the one when the client signed: the repair day comes next. */
  const needsDay = Boolean(partsPaid && signed && client.date <= localDay(signed.signedAt))
  const repairMoved = (day: string) => needsDay && client.status === 'in_progress' && day > localDay(Date.now())
  return { client, work, token, value, error: mine.error, open, setOpen, load, keep, actions, serviceCallCents, onlyVisit, canSign, signed, left, dueNow, partsPaid, needsDay, repairMoved }
}
type Approval = ReturnType<typeof useClientApproval>

type Step = { label: string; icon: ReactNode; run: () => void; waits?: boolean }
/** The buttons at the bottom of an order that is on site or done: the parts money first, then the day of the repair. */
export function approvalSteps<T extends Step>(approval: Approval, status: string, steps: T[]): (T | Step)[] {
  const last = steps[steps.length - 1]
  if (!last || !['in_progress', 'complete'].includes(status) || approval.left <= 0) return steps
  if (approval.dueNow > 0) return [...steps.slice(0, -1), { ...last, label: `Take payment ${approvalMoney(approval.dueNow)}` }]
  return approval.needsDay && status === 'in_progress' ? [{ ...last, label: 'Take payment' }, { label: 'Repair day', icon: <CalendarDays size={20} />, run: approval.actions.chooseDay, waits: true }] : steps
}

function Lines({ items, totalCents, plan }: { items: ApprovalItem[]; totalCents: number; plan?: PaymentPlan }) {
  return <div>{items.map((item, index) => <span key={index} className="approval-line"><span>{item.label}{item.quantity === 1 ? '' : ` x ${item.quantity}`}</span>{approvalMoney(item.amountCents)}</span>)}
    <strong className="approval-line"><span>Total</span>{approvalMoney(totalCents)}</strong>
    {plan ? <PlanLines plan={plan} /> : null}</div>
}

function PlanLines({ plan }: { plan: PaymentPlan }) {
  return <>{([['Already paid', plan.paidCents], ['Due today, before the repair', plan.todayCents], ['Due when the repair is finished', plan.laterCents]] as const)
    .filter(([, amount]) => amount > 0).map(([label, amount]) => <span key={label} className="approval-line plan"><span>{label}</span>{approvalMoney(amount)}</span>)}</>
}

function Signed({ entry, earlier }: { entry: StaffApproval; earlier?: boolean }) {
  const signed = entry.signed
  if (!signed) return null
  return <details className="ui-disclosure">
    <summary><span>{signed.signerName}<small>{when(signed.signedAt)}, {approvalMoney(signed.totalCents)}</small></span><span className={`ui-tag${earlier ? '' : ' complete'}`}>{earlier ? 'Earlier' : 'Signed'}</span></summary>
    <div>
      <svg className="approval-ink" viewBox={`0 0 ${signatureWidth} ${signatureHeight}`} role="img" aria-label={`Signature of ${signed.signerName}`}><path d={signaturePath(signed.strokes)} /></svg>
      <p className="approval-text">{signed.diagnosis}</p>
      <Lines items={signed.items} totalCents={signed.totalCents} plan={signed} />
      <p>{signed.agreement}</p>
      <p><a href={entry.url} target="_blank" rel="noreferrer">Open the signed page</a></p>
    </div>
  </details>
}

function Declined({ entry, approval }: { entry: DeclinedQuote; approval: Approval }) {
  const { onlyVisit, work, actions } = approval
  const [busy, setBusy] = useState(false)
  // The fee already paid stays in the order: by the booking terms it is not credited to a repair approved later.
  const putBack = async () => {
    setBusy(true)
    const quote = entry.quote as Partial<Line>[]
    await actions.saveItems(work.paidCents > 0 ? [...work.items, ...quote.filter(item => !isServiceCall(item.label || ''))] : quote)
    setBusy(false)
  }
  return <details className="ui-disclosure">
    <summary><span>Declined quote<small>{when(entry.declinedAt)}, {approvalMoney(entry.totalCents)}</small></span><span className="ui-tag">Declined</span></summary>
    <div><Lines items={entry.items} totalCents={entry.totalCents} />
      {onlyVisit && entry.quote.length ? <button type="button" className="ui-btn" disabled={busy} onClick={() => void putBack()}>{busy ? 'Saving...' : 'The client agreed later: put it back'}</button> : null}</div>
  </details>
}

export function ClientApprovalSection({ approval }: { approval: Approval }) {
  const { value, error, setOpen, load, onlyVisit, canSign, signed, dueNow, partsPaid, needsDay, left, work, actions, client } = approval
  if (!value) return error ? <section><h2>Client signature<button type="button" className="ui-link" onClick={() => void load()}>Retry</button></h2><p role="alert">{error}</p></section> : null
  const waiting = canSign && value.open?.status === 'waiting' ? value.open : null
  return <section className="client-approval">
    <h2>Client signature</h2>
    {canSign && value.signed.length && !value.current ? <p className="approval-changed" role="status">The repair or its price changed after the client signed.</p> : null}
    {waiting ? <button type="button" className="ui-line" onClick={() => setOpen('sign')}><PenLine size={22} /><span>Waiting for the client to sign<small>Text prepared {when(waiting.preparedAt)}. Tap to send again or edit.</small></span></button>
      : value.current ? null
        : <button type="button" className="ui-btn" disabled={!canSign} onClick={() => setOpen('sign')}><PenLine size={20} />{value.signed.length ? 'Get a new signature' : 'Get the signature by text'}</button>}
    {canSign && work.paidCents === 0 && !value.current ? <button type="button" className="ui-btn" onClick={() => setOpen('decline')}><X size={20} />Client declined the repair</button> : null}
    {waiting || value.current ? null : <p className="ui-hint">{canSign ? 'The client reads the diagnosis, the price and when to pay, and signs on their phone.' : onlyVisit ? 'For a repair, add the work and the part above first.' : 'Add the repair and its price above first.'}</p>}
    {signed && (signed.todayCents > 0 || left > 0) ? <div className="approval-work" role="status">
      {signed.todayCents > 0 ? <span className="approval-line"><span>Today, before the repair</span>{dueNow > 0 ? approvalMoney(dueNow) : 'Paid'}</span> : null}
      {left - dueNow > 0 ? <span className="approval-line"><span>When the repair is finished</span>{approvalMoney(left - dueNow)}</span> : null}
      {partsPaid && needsDay ? <><p>The money for today is in. Order the part and choose the day of the repair.</p>
        {client.status === 'in_progress' ? null : <button type="button" className="ui-btn" onClick={actions.chooseDay}><CalendarDays size={20} />Repair day</button>}</> : null}
    </div> : null}
    {/* Also after signing: the parts money was given back and voided, and the client pays only for the visit. */}
    {value.current && canSign && work.paidCents === 0 ? <button type="button" className="ui-btn" onClick={() => setOpen('decline')}><X size={20} />Client declined the repair</button> : null}
    {value.signed.map((entry, index) => <Signed key={entry.id} entry={entry} earlier={index > 0 || !value.current} />)}
    {value.declined.map(entry => <Declined key={entry.id} entry={entry} approval={approval} />)}
  </section>
}

/** A reminder beside the payment. It never blocks taking money. */
export function ClientApprovalHint({ approval, onOpen }: { approval: Approval; onOpen: () => void }) {
  const { value, canSign, setOpen } = approval
  if (!value || value.current || !canSign) return null
  const waiting = value.open?.status === 'waiting'
  return <p className="approval-changed">{waiting ? 'The client has not signed yet.' : 'No client signature for this price yet.'}
    <button type="button" className="ui-link" onClick={() => { onOpen(); setOpen('sign') }}>{waiting ? 'Send again' : 'Get signature'}</button></p>
}

export function ClientApprovalSheet({ approval }: { approval: Approval }) {
  return approval.open === 'sign' ? <ApprovalForm approval={approval} /> : approval.open === 'decline' ? <DeclineForm approval={approval} /> : null
}

function DeclineForm({ approval }: { approval: Approval }) {
  const { client, work, token, keep, setOpen, actions, serviceCallCents } = approval
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const decline = async () => {
    if (busy) return
    setBusy(true); setProblem('')
    try {
      // The quote is kept first, so nothing is lost if the second step fails and is pressed again.
      const next = await declineJobApproval(client.id, token)
      const visit = work.items.find(item => isServiceCall(item.label))
      if (!await actions.saveItems([visit || { id: `item-${crypto.randomUUID()}`, label: 'Service call', quantity: 1, baseUnitPriceCents: serviceCallCents, pricingVersion: 'service-call-base-v1' } as Partial<Line>])) throw new Error('The order was not changed. Try again.')
      keep(next)
      setOpen('')
      actions.takePayment()
    } catch (error) { setProblem(error instanceof Error ? error.message : 'The order was not changed. Try again.'); setBusy(false) }
  }
  const visit = work.items.find(item => isServiceCall(item.label)), fee = visit ? cents(visit) : serviceCallCents
  return <Sheet title="Client declined the repair" note={client.customer} onClose={() => setOpen('')} footer={<>
    <button type="button" className="ui-btn" disabled={busy} onClick={() => setOpen('')}>Back</button>
    <button type="button" className="ui-btn go" disabled={busy} onClick={() => void decline()}>{busy ? 'Saving...' : `Leave only ${approvalMoney(fee)}`}</button>
  </>}>
    <p>The order will have one line, Service call {approvalMoney(fee)}, and you can take that payment right away.</p>
    <p className="ui-hint">The quote for {approvalMoney(work.totalCents)} stays saved in this order, in case the client agrees later.</p>
    {problem ? <p role="alert">{problem}</p> : null}
  </Sheet>
}

function ApprovalForm({ approval }: { approval: Approval }) {
  const { client, work, token, value, keep, setOpen, actions } = approval
  const [diagnosis, setDiagnosis] = useState(value?.open?.diagnosis || value?.signed[0]?.diagnosis || '')
  const [first, setFirst] = useState<string[]>(() => {
    if (value?.open) return value.open.first
    // Lines agreed before stay first, new parts join them, and a visit fee that is already paid counts as paid.
    const before = value?.signed[0]?.first || []
    return work.items.filter(item => before.includes(item.id) || (isServiceCall(item.label) ? work.paidCents > 0 : looksLikePart(item.label))).map(item => item.id)
  })
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const phone = client.phone.trim().replace(/[\s().-]/g, '')
  const native = Capacitor.isNativePlatform()
  const plan = paymentPlan(work.items.map(item => ({ id: item.id, cents: cents(item) })), first, work.totalCents, work.paidCents)
  const fee = work.paidCents === 0 ? work.items.find(item => isServiceCall(item.label)) : undefined

  const prepare = async () => {
    if (busy) return
    setBusy(true); setProblem(''); setNotice('')
    try {
      if (!/^\+?\d{10,15}$/.test(phone)) throw new Error('Add the client\'s phone number first.')
      if (native && !Capacitor.isPluginAvailable('SmsComposer')) throw new Error('Update the Android app to open the SMS composer.')
      const next = await prepareJobApproval(client.id, diagnosis, first, token)
      keep(next)
      const firstName = client.customer.trim().split(/\s+/)[0]
      const body = `${firstName ? `${firstName}, this` : 'This'} is Alex Appliance Repair. Please review the diagnosis and the repair price, then sign here:\n${next.open?.url || ''}`
      if (native) { await SmsComposer.open({ phone, body }); setOpen('') } else setText(body)
    } catch (error) { setProblem(error instanceof Error ? error.message : 'The text was not prepared. Try again.') } finally { setBusy(false) }
  }
  const waive = async () => {
    setBusy(true); setProblem('')
    if (!await actions.saveItems(work.items.filter(item => item !== fee))) setProblem('The order was not changed. Try again.')
    setBusy(false)
  }
  const copy = () => {
    const failed = () => setNotice('Unable to copy. Select and copy the message.')
    if (!navigator.clipboard) return failed()
    void navigator.clipboard.writeText(text).then(() => setNotice('Message copied, not sent.')).catch(failed)
  }

  return <Sheet title="Client signature" note={client.customer} onClose={() => setOpen('')} footer={text ? <>
    <button type="button" className="ui-btn" onClick={copy}><Copy size={19} />Copy</button>
    <a className="ui-btn go" href={`sms:${phone}?body=${encodeURIComponent(text)}`}><MessageSquare size={19} />Open in texts</a>
  </> : <button type="button" className="ui-btn go" disabled={busy} onClick={() => void prepare()}><MessageSquare size={19} />{busy ? 'One moment...' : 'Text the client'}</button>}>
    {text ? <label>Message<textarea className="customer-message-text" rows={6} value={text} onChange={event => setText(event.target.value)} /></label> : <>
      <label>What you found
        <textarea rows={3} maxLength={2000} value={diagnosis} disabled={busy} onChange={event => { setDiagnosis(event.target.value); setProblem('') }} placeholder="In English, the client reads this. For example: The drain pump is worn out and no longer runs." />
      </label>
      {fee && work.items.length > 1 ? <p className="approval-changed">{approvalMoney(cents(fee))} service call is still in this order.
        <button type="button" className="ui-link" disabled={busy} onClick={() => void waive()}>Take it off</button></p> : null}
      <fieldset className="payment-item-options approval-first" disabled={busy}><legend>Tick what the client pays today, before the repair</legend>
        {work.items.map(item => <label key={item.id}><input type="checkbox" checked={first.includes(item.id)} onChange={event => setFirst(event.target.checked ? [...first, item.id] : first.filter(id => id !== item.id))} />
          <span>{item.label || 'Service'}{(item.quantity ?? 1) === 1 ? '' : ` x ${item.quantity}`}</span><strong>{approvalMoney(cents(item))}</strong></label>)}
      </fieldset>
      <div className="approval-work">
        <strong className="approval-line"><span>The client approves</span>{approvalMoney(work.totalCents)}</strong>
        <PlanLines plan={plan} />
      </div>
      <p className="ui-hint">The text opens on this phone with the link ready. You press Send.</p>
    </>}
    {problem ? <p role="alert">{problem}</p> : null}
    {notice ? <p role="status" className="ui-hint">{notice}</p> : null}
  </Sheet>
}
