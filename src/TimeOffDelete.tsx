import { useEffect, useRef, useState } from 'react'
import { Sheet } from './crmUi'
import type { AvailabilityBlock } from './api'
import { workizTimeOffNote } from './schedule-time-off'

const deleteStyle = { background: 'var(--red)', borderColor: 'var(--red)', color: '#fff' }

export function TimeOffDeleteSheet({ block, when, onClose, onDelete, errorText }: {
  block: AvailabilityBlock
  when: string
  onClose: (deleted: boolean) => void
  onDelete: (id: string) => Promise<void>
  errorText: (error: unknown) => string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const open = useRef(true)
  useEffect(() => { open.current = true; return () => { open.current = false } }, [])
  const note = workizTimeOffNote(block.id)
  const remove = () => {
    setBusy(true)
    setError('')
    onDelete(block.id).then(() => { if (open.current) onClose(true) })
      .catch(reason => { setBusy(false); setError(reason instanceof TypeError ? 'Check the connection and try again.' : errorText(reason)) })
  }

  return <Sheet title={note ? 'Time off from Workiz' : 'Delete time off?'} note={when} onClose={() => onClose(false)} footer={note
    ? <button type="button" className="ui-btn" onClick={() => onClose(false)}>OK</button>
    : <>
      <button type="button" className="ui-btn" onClick={() => onClose(false)}>Keep</button>
      <button type="button" className="ui-btn go" style={deleteStyle} disabled={busy} onClick={remove}>{busy ? 'Deleting...' : 'Delete'}</button>
    </>}>
    <p>{note || 'This time will open for booking again.'}</p>
    {error ? <p role="alert" style={{ color: 'var(--red)' }}>Not deleted. {error}</p> : null}
  </Sheet>
}
