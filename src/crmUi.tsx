import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Headset, Menu, Plus, UsersRound, X } from 'lucide-react'
import { addDays, dayDate, dayText } from './crmDates'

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

// Folds the side menu into a column of icons. The choice is kept on this computer.
export function SideToggle() {
  const [small, setSmall] = useState(() => { try { return localStorage.getItem('alex-crm-side') === 'small' } catch { return false } })
  useLayoutEffect(() => { document.documentElement.classList.toggle('side-small', small) }, [small])
  const label = small ? 'Expand menu' : 'Collapse menu'
  return <button type="button" className="side-toggle" aria-label={label} title={label} aria-expanded={!small} onClick={() => {
    setSmall(!small)
    try { localStorage.setItem('alex-crm-side', small ? 'full' : 'small') } catch { /* The choice lasts until the page is closed. */ }
  }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18" /><path d={small ? 'm14 9 3 3-3 3' : 'm16 15-3-3 3-3'} /></svg></button>
}

export type TabPage = 'schedule' | 'clients' | 'receptionist'
export function BottomTabs({ current, canSeeCalls, newCalls, moreOpen, onGo, onNewJob, onMore }: {
  current: TabPage | 'more'
  canSeeCalls: boolean
  newCalls: number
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
    {canSeeCalls ? tab('receptionist', 'Calls', <><Headset size={22} />{newCalls ? <em aria-label={`${newCalls} new`}>{newCalls}</em> : null}</>) : null}
    <button type="button" aria-expanded={moreOpen} aria-current={current === 'more' || moreOpen ? 'page' : undefined} onClick={onMore}><Menu size={22} />More</button>
  </nav>
}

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
