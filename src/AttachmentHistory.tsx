import { useEffect, useState } from 'react'
import { FileImage } from 'lucide-react'
import { fetchJobAttachments, type JobAttachmentMetadata } from './api'

export function AttachmentHistory({ jobId, token, onOpen }: {
  jobId: string
  token?: string
  onOpen: (photo: JobAttachmentMetadata) => void
}) {
  const [files, setFiles] = useState<JobAttachmentMetadata[]>([])
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoaded(false)
    setError('')
    void fetchJobAttachments(jobId, token, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setFiles((result.archivedAttachments || []).sort((a, b) => String(b.hidden_at).localeCompare(String(a.hidden_at))))
        setLoaded(true)
      }
    }).catch(e => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Unable to load attachment history')
    })
    return () => controller.abort()
  }, [jobId, token, attempt])
  if (loaded && !files.length) return null
  return <section className="attachment-history" aria-label="Attachment history">
    <h2>Hidden files</h2>
    {error ? <><p role="alert">{error}</p><button type="button" className="secondary-action" onClick={() => setAttempt(value => value + 1)}>Retry</button></> : !loaded ? <p role="status">Loading history...</p> : files.map(file => (
      <article className="ui-line" key={file.id}>
        <FileImage size={22} aria-hidden="true" />
        <span>{file.display_name || file.original_filename}<small>Hidden {file.hidden_at ? new Date(file.hidden_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</small></span>
        <button type="button" className="ui-link" onClick={() => onOpen(file)}>View</button>
      </article>
    ))}
  </section>
}
