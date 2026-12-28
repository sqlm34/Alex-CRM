import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Copy, MessageSquare } from 'lucide-react'
import { reviewSms } from './reviewSms'
import { drivingDuration, etaMessage, etaRecipient } from './jobEta'
import { Sheet } from './crmUi'

const SmsComposer = registerPlugin<{ open(options: { phone: string; body: string }): Promise<void> }>('SmsComposer')

type MessageKind = 'eta' | 'review'
type Recipient = { customer: string; phone: string; address: string }

/** Prepares an ETA or review text. It never sends: the person presses Send in their own SMS app. */
export function useCustomerMessage() {
  const [kind, setKind] = useState<MessageKind | null>(null)
  const [busy, setBusy] = useState(false)
  const [phone, setPhone] = useState('')
  const [text, setText] = useState('')
  const [notice, setNotice] = useState('')
  const running = useRef(false)
  const active = useRef(false)
  const attempt = useRef(0)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  const close = useCallback(() => { attempt.current += 1; running.current = false; setBusy(false); setKind(null) }, [])
  const prepare = useCallback(async (nextKind: MessageKind, { customer, phone, address }: Recipient) => {
    if (running.current) return
    running.current = true
    const current = ++attempt.current
    const live = () => active.current && attempt.current === current
    setKind(nextKind)
    setBusy(true)
    setText('')
    setNotice('')
    try {
      const recipient = nextKind === 'review' ? reviewSms(customer, phone) : etaRecipient(customer, phone, address)
      setPhone(recipient.phone)
      if (Capacitor.isNativePlatform() && !Capacitor.isPluginAvailable('SmsComposer')) {
        throw new Error('Update the Android app to open the SMS composer.')
      }
      const result = nextKind === 'review'
        ? { text: reviewSms(customer, phone).text, fromMinutes: 0, toMinutes: 0 }
        : etaMessage(recipient.firstName, await drivingDuration(address.trim()))
      if (!live()) return
      if (Capacitor.isNativePlatform()) {
        await SmsComposer.open({ phone: recipient.phone, body: result.text })
        if (live()) setNotice('SMS composer opened. Review the message and press Send yourself.')
      } else {
        setText(result.text)
        setNotice(nextKind === 'review' ? 'Review request prepared, not sent.' : `ETA: ${result.fromMinutes}-${result.toMinutes} minutes. Message prepared, not sent.`)
      }
    } catch (error) {
      if (live()) setNotice(error instanceof Error ? error.message : 'Cannot prepare the message.')
    } finally {
      if (attempt.current === current) {
        running.current = false
        if (active.current) setBusy(false)
      }
    }
  }, [])
  const copy = () => {
    if (!navigator.clipboard) { setNotice('Unable to copy. Select and copy the message.'); return }
    void navigator.clipboard.writeText(text).then(() => setNotice('Message copied, not sent.')).catch(() => setNotice('Unable to copy. Select and copy the message.'))
  }
  return { kind, busy, phone, text, notice, prepare, close, copy, setText }
}

export function CustomerMessageSheet({ message }: { message: ReturnType<typeof useCustomerMessage> }) {
  const { kind, busy, phone, text, notice } = message
  if (!kind) return null
  return <Sheet title={kind === 'eta' ? 'Text the arrival time' : 'Ask for a review'} onClose={message.close} footer={text ? <>
    <button type="button" className="ui-btn" onClick={message.copy}><Copy size={19} />Copy</button>
    <a className="ui-btn go" href={`sms:${phone}?body=${encodeURIComponent(text)}`}><MessageSquare size={19} />Open in texts</a>
  </> : <button type="button" className="ui-btn" onClick={message.close}>Close</button>}>
    {busy ? <p role="status">{kind === 'eta' ? 'Checking the drive time...' : 'Preparing...'}</p> : null}
    {text ? <label>Message<textarea className="customer-message-text" rows={7} value={text} onChange={event => message.setText(event.target.value)} /></label> : null}
    {notice ? <p role="status" className="ui-hint">{notice}</p> : null}
  </Sheet>
}
