import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Headset, Menu, Plus, UsersRound, X } from 'lucide-react'

export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false)
  useEffect(() => {
    const media = window.matchMedia?.(query)
    if (!media) return
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

// Open sheets, topmost last, so the phone's Back button can close them first.
const openSheets: (() => void)[] = []
export function closeTopSheet() {
  const close = openSheets.at(-1)
  close?.()
  return Boolean(close)
}

export function Sheet({ title, note, onClose, children, footer, className = '' }: {
  title: string
  note?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  className?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const element = dialog.current
    const entry = () => close.current()
    const overflow = document.body.style.overflow
    element?.showModal()
    openSheets.push(entry)
    document.body.style.overflow = 'hidden'
    return () => {
      openSheets.splice(openSheets.indexOf(entry), 1)
      document.body.style.overflow = overflow
      element?.close()
    }
  }, [])
  return createPortal(<dialog ref={dialog} className={`ui-sheet ${className}`} aria-label={title} data-disable-swipe-back
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <section>
      <header><h2>{note ? <small>{note}</small> : null}{title}</h2><button type="button" className="ui-icon" aria-label="Close" onClick={onClose}><X size={22} /></button></header>
      <div className="ui-sheet-body">{children}</div>
      {footer ? <footer>{footer}</footer> : null}
    </section>
  </dialog>, document.body)
}

export type TabPage = 'schedule' | 'clients' | 'receptionist'
export function BottomTabs({ current, canSeeCalls, waitingCalls, moreOpen, onGo, onNewJob, onMore }: {
  current: TabPage | 'more'
  canSeeCalls: boolean
  waitingCalls: number
  moreOpen: boolean
  onGo: (page: TabPage) => void
  onNewJob: () => void
  onMore: () => void
}) {
  const tab = (page: TabPage, label: string, icon: ReactNode) => <button type="button" aria-current={current === page && !moreOpen ? 'page' : undefined} onClick={() => onGo(page)}>{icon}{label}</button>
  return <nav className={`bottom-tabs${canSeeCalls ? '' : ' four'}`} aria-label="Main sections" data-disable-swipe-back>
    {tab('schedule', 'Schedule', <CalendarDays size={22} />)}
    {tab('clients', 'Clients', <UsersRound size={22} />)}
    <button type="button" className="new-job-tab" aria-label="New job" onClick={onNewJob}><span><Plus size={25} /></span></button>
    {canSeeCalls ? tab('receptionist', 'Calls', <><Headset size={22} />{waitingCalls ? <em aria-label={`${waitingCalls} waiting for a call`}>{waitingCalls}</em> : null}</>) : null}
    <button type="button" aria-expanded={moreOpen} aria-current={current === 'more' || moreOpen ? 'page' : undefined} onClick={onMore}><Menu size={22} />More</button>
  </nav>
}

const dayDate = (value: string) => new Date(`${value}T12:00:00Z`)
const dayText = (value: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(dayDate(value))
export const addDays = (value: string, days: number) => {
  const date = dayDate(value)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
export const dayHeading = (value: string, today: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { name: value || 'No date', date: '' }
  const name = value === today ? 'Today' : value === addDays(today, 1) ? 'Tomorrow' : dayText(value, { weekday: 'long' })
  return { name, date: dayText(value, value.slice(0, 4) === today.slice(0, 4) ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }) }
}
/** "Today", "Tomorrow", "Sat, Dec 26", and the year only when it is not this one. */
export const shortDay = (value: string, today: string) => {
  const heading = dayHeading(value, today)
  return !heading.date || value === today || heading.name === 'Tomorrow' ? heading.name : `${dayText(value, { weekday: 'short' })}, ${heading.date}`
}
/** "9:00 AM - 11:00 AM; 1:00 PM - 3:00 PM" reads "9 AM to 11 AM, 1 PM to 3 PM". */
export const plainWindows = (value: string) => value.split(';').map(part => part.trim().replaceAll(':00', '').replace(' - ', ' to ')).filter(Boolean).join(', ')

export function WeekStrip({ day, today, visits, closed, onChoose }: {
  day: string
  today: string
  visits: Map<string, number>
  closed: Set<string>
  onChoose: (day: string) => void
}) {
  const monday = addDays(day, -((dayDate(day).getUTCDay() + 6) % 7))
  return <div className="week-strip" aria-label="Week">
    <div className="week-head"><span>{dayText(monday, { month: 'long', year: 'numeric' })}</span>
      {day !== today ? <button type="button" className="ui-link" onClick={() => onChoose(today)}>Today</button> : null}
      <button type="button" className="ui-icon" aria-label="Previous week" onClick={() => onChoose(addDays(monday, -7))}><ChevronLeft size={20} /></button>
      <button type="button" className="ui-icon" aria-label="Next week" onClick={() => onChoose(addDays(monday, 7))}><ChevronRight size={20} /></button>
    </div>
    <div className="week-days">{Array.from({ length: 7 }, (_, index) => {
      const value = addDays(monday, index)
      const count = visits.get(value) || 0
      return <button type="button" key={value} className={`${closed.has(value) ? 'closed' : ''}${value === today ? ' is-today' : ''}`} aria-pressed={value === day}
        aria-label={`${dayText(value, { weekday: 'long', month: 'long', day: 'numeric' })}, ${count} ${count === 1 ? 'visit' : 'visits'}${closed.has(value) ? ', time off' : ''}`} onClick={() => onChoose(value)}>
        {dayText(value, { weekday: 'short' })}<b>{dayText(value, { day: 'numeric' })}</b><i>{Array.from({ length: Math.min(count, 4) }, (_, dot) => <u key={dot} />)}</i>
      </button>
    })}</div>
  </div>
}
