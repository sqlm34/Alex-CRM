import { useId, useState } from 'react'
import { isLivePayment, isReturnedPayment, linesForAmount, lineStates, shareAmong, type LinePayment, type LineState, type PaidLine } from '../shared/linePayments'
import { Sheet } from './crmUi'
import type { Lines } from './useLinePayments'
import './LinePayments.css'

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`
const toCents = (amount: string) => Math.round(Number(amount.replace(/[$,\s]/g, '')) * 100) || 0

/** Beside the price of a line: Paid, what part of it is paid, or Refund. */
export function LineTags({ state }: { state?: LineState }) {
  if (!state || !(state.paid || state.refunded)) return null
  return <>{state.paid ? state.left ? <span className="ui-tag warn">Part paid {money(state.paid)}</span> : <span className="ui-tag complete">Paid</span> : null}
    {state.refunded ? <span className="ui-tag owe">Refund{state.refunded < state.left ? ` ${money(state.refunded)}` : ''}</span> : null}</>
}

type Row = { id: string; label: string; cents: number; left: number }
function LineTicks({ legend, rows, picked, shares, disabled, onTick }: { legend: string; rows: Row[]; picked: string[]; shares: PaidLine[]; disabled: boolean; onTick: (id: string, on: boolean) => void }) {
  return <fieldset className="payment-item-options" disabled={disabled}><legend>{legend}</legend>{rows.map(row => {
    const share = shares.find(line => line.id === row.id)?.cents
    return <label key={row.id} className="tap-payment-item">
      <input type="checkbox" checked={picked.includes(row.id)} disabled={row.cents > 0 && row.left === 0} onChange={event => onTick(row.id, event.target.checked)} />
      <span>{row.label}</span>
      {row.cents > 0 && row.left === 0 ? <em className="ui-tag complete">Paid</em> : <strong>{share !== undefined && share < row.left ? `${money(share)} of ` : ''}{money(row.left)}</strong>}
    </label>
  })}</fieldset>
}

/** The amount of a new payment and what it is for. The ticks are saved with the payment, and the lines show them. */
export function PaymentAmountFields({ lines, totalCents, paidCents, amount, onAmountChange, disabled = false, agreedCents = 0, agreedIds = [] }: {
  lines: Lines; totalCents: number; paidCents: number; amount: string
  onAmountChange: (amount: string) => void
  disabled?: boolean
  /** What the client signed to pay today and has not paid yet, and the lines it is for. */
  agreedCents?: number; agreedIds?: string[]
}) {
  const [picked, setPicked] = useState<string[]>([])
  const [byHand, setByHand] = useState(false)
  const { balanceCents } = lines, id = useId()
  const rows: Row[] = lines.work.map(line => ({ ...line, left: lines.states[line.id]?.left ?? line.cents }))
  const open = rows.filter(row => row.left > 0), left = (ids: string[]) => open.reduce((sum, row) => ids.includes(row.id) ? sum + row.left : sum, 0)
  const put = (value: string, ids: string[], hand = false) => { setPicked(ids); setByHand(hand); lines.pick(shareAmong(ids, toCents(value), open)); onAmountChange(value) }
  const type = (value: string) => {
    const cents = toCents(value)
    // A line ticked by hand and then a smaller amount: a part of that line.
    if (byHand && picked.length === 1 && cents <= left(picked)) put(value, picked, true)
    else put(value, linesForAmount(cents, open))
  }
  const fill = (cents: number, ids: string[]) => put((cents / 100).toFixed(2), left(ids) === cents ? ids : [])
  const tick = (id: string, on: boolean) => {
    const next = on ? [...picked, id] : picked.filter(one => one !== id)
    // Taking off a tick that came with the typed amount keeps the amount.
    if (!on && !byHand) put(amount, next)
    else put((left(next) / 100).toFixed(2), next, true)
  }
  return <>
    <dl className="tap-payment-summary">
      <div><dt>Order total</dt><dd>{money(totalCents)}</dd></div>
      <div><dt>Paid</dt><dd>{money(paidCents)}</dd></div>
      <div><dt>Remaining</dt><dd>{money(balanceCents)}</dd></div>
    </dl>
    <label className="tap-payment-amount-heading" htmlFor={id}>Payment amount</label>
    <input id={id} className="payment-amount" inputMode="decimal" value={amount} placeholder="Enter amount received" disabled={disabled} onChange={event => type(event.target.value)} />
    {agreedCents > 0 && agreedCents < balanceCents ? <button type="button" className="back-button" disabled={disabled} onClick={() => fill(agreedCents, agreedIds)}>Agreed for today, {money(agreedCents)}</button> : null}
    <button type="button" className="back-button" disabled={disabled} onClick={() => fill(balanceCents, open.map(row => row.id))}>All that is left, {money(balanceCents)}</button>
    <LineTicks legend="Or tick what is being paid" rows={rows} picked={picked} shares={shareAmong(picked, toCents(amount), open)} disabled={disabled} onTick={tick} />
    {toCents(amount) > 0 && toCents(amount) < balanceCents && !picked.length ? <p className="ui-hint">Tick what this money is for, and that line will show it as paid.</p> : null}
  </>
}

/** Under a payment: the lines it was for. Asked about only where the order cannot know it by itself. */
export function PaymentFor({ lines, paymentId, disabled }: { lines: Lines; paymentId: string; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const payment = lines.payments.find(one => one.id === paymentId), returned = Boolean(payment && isReturnedPayment(payment, lines.saved))
  if (!lines.saved || !lines.ownLines || !payment || !(returned || isLivePayment(payment))) return null
  const known = lines.saved.lines[paymentId] || [], priced = lines.work.filter(line => line.cents > 0)
  if (!priced.length || (!known.length && !returned && (lines.balanceCents <= 0 || priced.length === 1))) return null
  return <><button type="button" className="payment-for" disabled={disabled} onClick={() => setOpen(true)}>{known.length ? `For ${known.map(line => line.label).join(', ')}` : 'Choose what it was for'}</button>
    {open ? <PaymentForSheet lines={lines} payment={payment} returned={returned} known={known} onClose={() => setOpen(false)} /> : null}</>
}

function PaymentForSheet({ lines, payment, returned, known, onClose }: { lines: Lines; payment: LinePayment; returned: boolean; known: PaidLine[]; onClose: () => void }) {
  // What the other payments leave of each line. Money already given back takes nothing away from a line.
  const [rows] = useState<Row[]>(() => {
    const others = lineStates(lines.work, lines.payments.filter(one => one.id !== payment.id), lines.saved, 1)
    return lines.work.filter(line => line.cents > 0).map(line => ({ ...line, left: returned ? line.cents : others[line.id].left }))
  })
  const [picked, setPicked] = useState(() => known.map(line => line.id).filter(id => rows.some(row => row.id === id && row.left > 0)))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const shares = shareAmong(picked, payment.cents, rows), rest = payment.cents - shares.reduce((sum, line) => sum + line.cents, 0)
  const save = async () => {
    setBusy(true); setProblem('')
    try { await lines.save(payment.id, shares); onClose() } catch (error) { setProblem(error instanceof Error ? error.message : 'Not saved. Try again.'); setBusy(false) }
  }
  return <Sheet title={returned ? 'What was refunded?' : 'What was this payment for?'} note={money(payment.cents)} onClose={onClose} footer={<>
    <button type="button" className="ui-btn" disabled={busy} onClick={onClose}>Cancel</button>
    <button type="button" className="ui-btn go" disabled={busy} onClick={() => void save()}>{busy ? 'Saving...' : 'Save'}</button></>}>
    <LineTicks legend="Tick the work and parts" rows={rows} picked={picked} shares={shares} disabled={busy} onTick={(id, on) => setPicked(on ? [...picked, id] : picked.filter(one => one !== id))} />
    {picked.length && rest > 0 ? <p className="ui-hint">{money(rest)} of this payment is not on any line yet.</p> : null}
    <p className="ui-hint">This changes only the marks. The payment stays as it is.</p>
    {problem ? <p role="alert">{problem}</p> : null}
  </Sheet>
}
