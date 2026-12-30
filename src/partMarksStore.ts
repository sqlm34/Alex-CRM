import { useEffect } from 'react'
import type { PartMark, PartMarkName, PartMarks } from '../shared/partMarks'
import { fetchPartMarks, savePartMark } from './api'

// One copy of the marks for the whole page: the lists only read it, the order changes it.
let marks: PartMarks | null = null
let changes = 0
let saving = 0
const listeners = new Set<() => void>()
const put = (next: PartMarks | null) => { marks = next; listeners.forEach(listener => listener()) }

export const partMarks = () => marks
export function watchPartMarks(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const forgetPartMarks = () => { changes++; put(null) }

/** null means the server has no marks yet: then nothing about them is shown. A failed look keeps what was shown before. */
async function loadPartMarks(token: string) {
  const started = changes
  try {
    const loaded = await fetchPartMarks(token)
    // A mark changed on this device while the answer was on its way is newer than the answer.
    if (started === changes && !saving && JSON.stringify(loaded) !== JSON.stringify(marks)) put(loaded)
  } catch { /* the next look tries again */ }
}

export async function changePartMark(jobId: string, mark: PartMarkName, on: boolean, token?: string) {
  const none: PartMark = { ordered: false, got: false }
  const set = (value: Partial<PartMark>) => { changes++; put({ ...marks, [jobId]: { ...none, ...marks?.[jobId], ...value } }) }
  set({ [mark]: on })
  saving++
  try {
    const saved = await savePartMark(jobId, mark, on, token)
    set({ [mark]: saved[mark] })
  } catch (error) {
    set({ [mark]: !on })
    throw error
  } finally { saving-- }
}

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
