import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Copy, MessageSquare, PenLine } from 'lucide-react'
import { approvalMoney, signatureHeight, signaturePath, signatureWidth, type JobApprovals, type StaffApproval } from '../shared/clientApproval'
import { fetchJobApprovals, prepareJobApproval } from './api'
import { Sheet } from './crmUi'
import './ClientApproval.css'

const SmsComposer = registerPlugin<{ open(options: { phone: string; body: string }): Promise<void> }>('SmsComposer')
const when = (value: string) => new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

type Work = { items: { label: string; quantity?: number; lineTotalCents?: number }[]; totalCents: number }
type Client = { id: string; customer: string; phone: string }

/** The client's signature under the diagnosis, the repair and the price of one order. */
export function useClientApproval(client: Client, work: Work, token: string | undefined, ready: boolean) {
  const [state, setState] = useState<{ jobId: string; value: JobApprovals | null; error: string }>({ jobId: '', value: null, error: '' })
  const [open, setOpen] = useState(false)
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
  const waiting = mine.value?.open?.status === 'waiting'
  useEffect(() => {
    if (!waiting) return
    // While the client is signing, the order in front of the technician updates by itself.
    const look = () => { if (document.visibilityState === 'visible') void load() }
    const timer = window.setInterval(look, 6000)
    document.addEventListener('visibilitychange', look)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', look) }
  }, [load, waiting])
  return { client, work, token, value: mine.value, error: mine.error, open, setOpen, load, keep }
}
type Approval = ReturnType<typeof useClientApproval>

function Signed({ entry, earlier }: { entry: StaffApproval; earlier?: boolean }) {
  const signed = entry.signed
  if (!signed) return null
  return <details className="ui-disclosure">
    <summary><span>{signed.signerName}<small>{when(signed.signedAt)}, {approvalMoney(signed.totalCents)}</small></span><span className={`ui-tag${earlier ? '' : ' complete'}`}>{earlier ? 'Earlier' : 'Signed'}</span></summary>
    <div>
      <svg className="approval-ink" viewBox={`0 0 ${signatureWidth} ${signatureHeight}`} role="img" aria-label={`Signature of ${signed.signerName}`}><path d={signaturePath(signed.strokes)} /></svg>
      <p className="approval-text">{signed.diagnosis}</p>
      <p>{signed.items.map((item, index) => <span key={index} className="approval-line"><span>{item.label}{item.quantity === 1 ? '' : ` x ${item.quantity}`}</span>{approvalMoney(item.amountCents)}</span>)}
        <strong className="approval-line"><span>Total</span>{approvalMoney(signed.totalCents)}</strong></p>
      <p>{signed.agreement}</p>
      <p><a href={entry.url} target="_blank" rel="noreferrer">Open the signed page</a></p>
    </div>
  </details>
}

export function ClientApprovalSection({ approval }: { approval: Approval }) {
  const { value, error, work, setOpen, load } = approval
  if (!value) return error ? <section><h2>Client signature<button type="button" className="ui-link" onClick={() => void load()}>Retry</button></h2><p role="alert">{error}</p></section> : null
  const waiting = value.open?.status === 'waiting' ? value.open : null
  const priced = work.totalCents > 0
  return <section className="client-approval">
    <h2>Client signature</h2>
    {value.signed.length && !value.current ? <p className="approval-changed" role="status">The repair or its price changed after the client signed.</p> : null}
    {waiting ? <button type="button" className="ui-line" onClick={() => setOpen(true)}><PenLine size={22} /><span>Waiting for the client to sign<small>Text prepared {when(waiting.preparedAt)}. Tap to send again or edit.</small></span></button>
      : value.current ? null
        : <button type="button" className="ui-btn" disabled={!priced} onClick={() => setOpen(true)}><PenLine size={20} />{value.signed.length ? 'Get a new signature' : 'Get the signature by text'}</button>}
    {waiting || value.current ? null : <p className="ui-hint">{priced ? 'The client reads the diagnosis and the price and signs on their phone.' : 'Add the repair and its price above first.'}</p>}
    {value.signed.map((entry, index) => <Signed key={entry.id} entry={entry} earlier={index > 0 || !value.current} />)}
  </section>
}

/** A reminder beside the payment. It never blocks taking money. */
export function ClientApprovalHint({ approval, onOpen }: { approval: Approval; onOpen: () => void }) {
  const { value, work, setOpen } = approval
  if (!value || value.current || work.totalCents <= 0) return null
  return <p className="approval-changed">{value.open?.status === 'waiting' ? 'The client has not signed yet.' : 'No client signature for this price yet.'}
    <button type="button" className="ui-link" onClick={() => { onOpen(); setOpen(true) }}>{value.open?.status === 'waiting' ? 'Send again' : 'Get signature'}</button></p>
}

export function ClientApprovalSheet({ approval }: { approval: Approval }) {
  return approval.open ? <ApprovalForm approval={approval} /> : null
}

function ApprovalForm({ approval }: { approval: Approval }) {
  const { client, work, token, value, keep, setOpen } = approval
  const [diagnosis, setDiagnosis] = useState(value?.open?.diagnosis || value?.signed[0]?.diagnosis || '')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const phone = client.phone.trim().replace(/[\s().-]/g, '')
  const native = Capacitor.isNativePlatform()

  const prepare = async () => {
    if (busy) return
    setBusy(true); setProblem(''); setNotice('')
    try {
      if (!/^\+?\d{10,15}$/.test(phone)) throw new Error('Add the client\'s phone number first.')
      if (native && !Capacitor.isPluginAvailable('SmsComposer')) throw new Error('Update the Android app to open the SMS composer.')
      const next = await prepareJobApproval(client.id, diagnosis, token)
      keep(next)
      const firstName = client.customer.trim().split(/\s+/)[0]
      const body = `${firstName ? `${firstName}, this` : 'This'} is Alex Appliance Repair. Please review the diagnosis and the repair price, then sign here:\n${next.open?.url || ''}`
      if (native) { await SmsComposer.open({ phone, body }); setOpen(false) } else setText(body)
    } catch (error) { setProblem(error instanceof Error ? error.message : 'The text was not prepared. Try again.') } finally { setBusy(false) }
  }
  const copy = () => {
    const failed = () => setNotice('Unable to copy. Select and copy the message.')
    if (!navigator.clipboard) return failed()
    void navigator.clipboard.writeText(text).then(() => setNotice('Message copied, not sent.')).catch(failed)
  }

  return <Sheet title="Client signature" note={client.customer} onClose={() => setOpen(false)} footer={text ? <>
    <button type="button" className="ui-btn" onClick={copy}><Copy size={19} />Copy</button>
    <a className="ui-btn go" href={`sms:${phone}?body=${encodeURIComponent(text)}`}><MessageSquare size={19} />Open in texts</a>
  </> : <button type="button" className="ui-btn go" disabled={busy} onClick={() => void prepare()}><MessageSquare size={19} />{busy ? 'Preparing...' : 'Text the client'}</button>}>
    {text ? <label>Message<textarea className="customer-message-text" rows={6} value={text} onChange={event => setText(event.target.value)} /></label> : <>
      <label>What you found
        <textarea rows={4} maxLength={2000} value={diagnosis} disabled={busy} onChange={event => { setDiagnosis(event.target.value); setProblem('') }} placeholder="In English, the client reads this. For example: The drain pump is worn out and no longer runs." />
      </label>
      <div className="approval-work">
        <strong>The client approves</strong>
        {work.items.map((item, index) => <span key={index} className="approval-line"><span>{item.label || 'Service'}{(item.quantity ?? 1) === 1 ? '' : ` x ${item.quantity}`}</span>{approvalMoney(item.lineTotalCents || 0)}</span>)}
        <strong className="approval-line"><span>Total</span>{approvalMoney(work.totalCents)}</strong>
      </div>
      <p className="ui-hint">The text opens on this phone with the link ready. You press Send.</p>
    </>}
    {problem ? <p role="alert">{problem}</p> : null}
    {notice ? <p role="status" className="ui-hint">{notice}</p> : null}
  </Sheet>
}
