import { useEffect, useState, useSyncExternalStore } from 'react'
import type { PartMarkName } from '../shared/partMarks'
import { changePartMark, forgetPartMarks, loadPartMarks, partMarks, watchPartMarks } from './partMarksStore'

const names: [PartMarkName, string][] = [['ordered', 'Ordered'], ['got', 'Got Parts']]

/** Keeps the marks fresh while someone is signed in, also those set on another device. */
export function usePartMarksSync(token?: string) {
  useEffect(() => {
    if (!token) return
    const look = () => { if (document.visibilityState !== 'hidden') void loadPartMarks(token) }
    look()
    const timer = window.setInterval(look, 30_000)
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', look)
      document.removeEventListener('visibilitychange', look)
      forgetPartMarks()
    }
  }, [token])
}

/** The marks of one order in a list. Nothing for an order without them. */
export function PartMarkTags({ jobId }: { jobId: string }) {
  const mark = useSyncExternalStore(watchPartMarks, partMarks)?.[jobId]
  return <>{names.map(([name, label]) => mark?.[name] ? <span className={`ui-tag part-mark ${name}`} key={name}>{label}</span> : null)}</>
}

/** The two marks in the open order: one tap puts a mark on, another takes it off. */
export function PartMarkButtons({ jobId, token }: { jobId: string; token?: string }) {
  const marks = useSyncExternalStore(watchPartMarks, partMarks)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  if (!marks) return null
  const change = (name: PartMarkName) => {
    setBusy(true)
    setProblem('')
    changePartMark(jobId, name, !marks[jobId]?.[name], token)
      .catch(error => setProblem(error instanceof Error ? error.message : 'Unable to save the mark'))
      .finally(() => setBusy(false))
  }
  return (
    <div className="part-marks" role="group" aria-label="Parts">
      {names.map(([name, label]) => <button type="button" className={`part-mark ${name}`} key={name} aria-pressed={Boolean(marks[jobId]?.[name])} disabled={busy} onClick={() => change(name)}>{label}</button>)}
      {problem ? <p role="alert">{problem}</p> : null}
    </div>
  )
}
