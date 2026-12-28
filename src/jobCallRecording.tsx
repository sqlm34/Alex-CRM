import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { configuredApiUrl } from './api'

type Recording = { available: boolean; url?: string; reason?: string }

// Recovered from the live bundle (release/job-call-recording, PR 124), which never reached the source branch.
async function fetchJobCallRecording(jobId: string, token: string, signal: AbortSignal): Promise<Recording> {
  const get = (path: string) => fetch(`${configuredApiUrl}/api/receptionist${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal })
  let response = await get(`/jobs/${encodeURIComponent(jobId)}/recording`)
  if (response.status === 404) {
    const history = await get('/calls?timeline=true')
    if (!history.ok) throw new Error('Unable to load call history.')
    const calls = await history.json() as { id: string; job_id?: string | null; outcome: string }[]
    const linked = [...new Set(calls.filter(call => call.job_id === jobId && call.outcome === 'booked').map(call => call.id))]
    if (linked.length !== 1) return { available: false, reason: linked.length ? 'More than one call is linked to this job.' : 'No AI call is linked to this job.' }
    response = await get(`/calls/${encodeURIComponent(linked[0])}/recording`)
  }
  if (!response.ok) throw new Error('Unable to load the recording.')
  const result = await response.json() as Recording
  if (result.available && result.url) {
    const url = new URL(result.url)
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid recording link.')
    return { available: true, url: url.href }
  }
  return { available: false, reason: result.reason || 'No recording is available for this call.' }
}

export function JobCallRecording({ jobId, token, onClose }: { jobId: string; token: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const [recording, setRecording] = useState<Recording | null>(null)
  const [playbackFailed, setPlaybackFailed] = useState(false)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const controller = new AbortController()
    fetchJobCallRecording(jobId, token, controller.signal)
      .then(result => { if (!controller.signal.aborted) setRecording(result) })
      .catch(() => { if (!controller.signal.aborted) setRecording({ available: false, reason: 'Could not load the recording. Try again.' }) })
    return () => { controller.abort(); element?.close() }
  }, [jobId, token])
  useEffect(() => {
    const element = audio.current
    element?.play().catch(() => undefined)
    return () => element?.pause()
  }, [recording?.url])
  return createPortal(
    <dialog ref={dialog} className="client-jobs-dialog" aria-labelledby="job-call-recording-title" data-disable-swipe-back onCancel={event => { event.preventDefault(); onClose() }}>
      <div className="panel-heading">
        <h3 id="job-call-recording-title">AI call recording</h3>
        <button type="button" className="client-jobs-close" aria-label="Close recording" onClick={onClose}><X size={22} /></button>
      </div>
      {recording?.url ? <>
        <audio ref={audio} controls src={recording.url} aria-label="AI call audio" style={{ width: '100%' }} onError={() => setPlaybackFailed(true)} />
        {playbackFailed ? <p role="status">The audio could not be played. Close and reopen to try again.</p> : null}
      </> : <p role="status">{recording ? recording.reason : 'Loading recording…'}</p>}
    </dialog>,
    document.body,
  )
}
