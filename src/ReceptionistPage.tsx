import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { ArrowLeft, Bell, CalendarDays, ChartNoAxesColumn, Check, ChevronRight, ClipboardList, Headset, History, Map as MapIcon, MapPin, Phone, RefreshCw, Save, Settings, ShieldOff, Smartphone, Trash2, UserRound, Wrench } from 'lucide-react'
import { callDate, callTimeZone, groupCallsByDate } from '../shared/receptionist-calendar'
import { callLocationMap, type CallLocation, type summarizeCallLocations } from '../shared/receptionist-location'
import { dayHeading } from './crmDates'
import { useMedia } from './crmUi'
import { onPushSync } from './notifications'
import { configuredApiUrl } from './api'
import { defaultReceptionistSettings, type ReceptionistSettings } from '../shared/receptionist'
import { boundaryFingerprint, validateAreaBoundary, zipCoverageStatus, type ZipCoverage } from '../shared/receptionist-area'
import './ReceptionistPage.css'
import { ReceptionistVip } from './ReceptionistVip'
import { BlockedNumbers } from './BlockedNumbers'
import { CallNumberBlock } from './CallNumberBlock'

type Call = { job_id?: string | null; channel?: 'web' | 'phone'; location?: CallLocation; id: string; provider: string; started_at: string; outcome: string; summary: string; phone_last_four: string; caller_phone?: string; duration_ms?: number | string | null; callback_kind?: string; support_category?: string | null; consent_source?: string | null; customer: string | null; reason: string | null; callback_status: string | null; cost_cents: number | string | null; latency_ms: number | string | null }
type Stats = { total_calls: number; booked_calls: number; pending_callbacks: number; priced_calls: number; recorded_cost_cents: number | string | null; mean_call_median_latency_ms: number | string | null }
const cost = (cents: number | string | null | undefined) => cents == null ? 'Not reported' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 3 }).format(Number(cents) / 100)
type Diagnostics = { schemaReady: boolean; environmentEnabled: boolean; retellConfigured: boolean; bookingEnabled: boolean; smsEnabled: boolean; recordingsEnabled: boolean; providerRecordingVerified: boolean; liveVerification: string; lastSignedCallAt: string | null }
type Tab = 'Emily settings' | 'Service area' | 'Callbacks' | 'Solicitations' | 'Abandoned calls' | 'Dashboard' | 'Calls' | 'Call locations' | 'Settings' | 'Diagnostics' | 'VIP Call Transfer' | 'Blocked Numbers'
const showCallInTab = (call: Call, tab: Tab) => tab === 'Solicitations'
  ? call.callback_status === 'pending' && call.support_category === 'business_solicitation'
  : tab === 'Callbacks' ? call.callback_status === 'pending' && call.callback_kind !== 'abandoned' && call.support_category !== 'business_solicitation' : true

const callTabs: { tab: Tab; label: string }[] = [
  { tab: 'Callbacks', label: 'Call back' }, { tab: 'Calls', label: 'All' }, { tab: 'Abandoned calls', label: 'Hung up' }, { tab: 'Solicitations', label: 'Sales' },
]
const settingsTabs: { tab: Tab; title: string; note: string; icon: ReactNode }[] = [
  { tab: 'Service area', title: 'Service area', note: 'ZIP codes, coverage, Indianapolis boundary', icon: <MapPin size={22} /> },
  { tab: 'Settings', title: 'What Emily books', note: 'On or off, appliances, diagnostic fee, phones', icon: <Wrench size={22} /> },
  { tab: 'Blocked Numbers', title: 'Blocked numbers', note: 'Block, unblock, history', icon: <ShieldOff size={22} /> },
  { tab: 'Call locations', title: 'Where calls come from', note: 'By city and ZIP, each month', icon: <MapIcon size={22} /> },
  { tab: 'Dashboard', title: 'Call numbers', note: 'Calls, bookings, cost, speed', icon: <ChartNoAxesColumn size={22} /> },
  { tab: 'Diagnostics', title: 'System check', note: 'Connections and a test notification', icon: <Smartphone size={22} /> },
]
const callResult = (call: Call) => call.support_category === 'business_solicitation' ? 'Sales call'
  : call.callback_kind === 'abandoned' ? 'Hung up'
    : call.callback_status === 'pending' ? 'Call back' : call.job_id ? 'Booked' : call.outcome.replaceAll('_', ' ')
const callTone = (call: Call) => call.job_id ? 'complete' : call.callback_status === 'pending' && call.support_category !== 'business_solicitation' ? 'warn' : ''
const duration = (call: Call) => call.duration_ms == null ? '' : `${Math.floor(Number(call.duration_ms) / 60000)}:${String(Math.floor(Number(call.duration_ms) / 1000) % 60).padStart(2, '0')} min`

export function ReceptionistPage({ token, callId = '', onSeen, onDetailClosed, onOpenJob, onOpenCustomer }: { token: string; callId?: string; onSeen?: (newestCallId: string) => void; onDetailClosed?: () => void; onOpenJob?: (id: string) => void; onOpenCustomer?: (id: string) => void }) {
  const [tab, setTab] = useState<Tab>('Callbacks')
  const [dateOpen, setDateOpen] = useState(false)
  // Open on the people waiting for a call; with nobody waiting, open on all calls.
  const tabChosen = useRef(Boolean(callId))
  const [calls, setCalls] = useState<Call[]>([])
  const [abandoned, setAbandoned] = useState<Call[]>([])
  const [audio, setAudio] = useState<{ id: string; url?: string; reason?: string }>({ id: '' })
  const [stats, setStats] = useState<Stats | null>(null)
  const [month, setMonth] = useState(() => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Indiana/Indianapolis', year: 'numeric', month: '2-digit' }).formatToParts(new Date())
    return `${parts.find(part => part.type === 'year')!.value}-${parts.find(part => part.type === 'month')!.value}`
  })
  const [locations, setLocations] = useState<(ReturnType<typeof summarizeCallLocations> & { month: string }) | null>(null)
  const [locationError, setLocationError] = useState('')
  const [settings, setSettings] = useState<ReceptionistSettings>(defaultReceptionistSettings)
  const [zipDraft, setZipDraft] = useState('')
  const [primaryZipDraft, setPrimaryZipDraft] = useState('')
  const [candidateZipDraft, setCandidateZipDraft] = useState('')
  const [boundaryDraft, setBoundaryDraft] = useState('')
  const [boundaryHash, setBoundaryHash] = useState('')
  const callbackRequest = useRef<AbortController | null>(null)
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [pushResult, setPushResult] = useState('')
  const [selected, setSelected] = useState<Call | null>(null)
  const [blockPhone, setBlockPhone] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [deleting, setDeleting] = useState(false)
  const deletedIds = useRef(new Set<string>())
  const detailDialog = useRef<HTMLDialogElement>(null)
  const audioRequest = useRef(0)
  const swipeStart = useRef<{ x: number; y: number; time: number } | null>(null)
  const selectedId = selected?.id
  // On a wide screen the open call stands beside the list instead of covering it.
  const split = useMedia('(min-width: 1120px)')
  useEffect(() => {
    if (!selectedId) return
    const dialog = detailDialog.current
    if (split) { dialog?.show(); return () => dialog?.close() }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog?.showModal()
    return () => { onDetailClosed?.(); dialog?.close(); document.body.style.overflow = overflow }
  }, [selectedId, onDetailClosed, split])
  const [callbackPhone, setCallbackPhone] = useState('')
  const request = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const result = await fetch(`${configuredApiUrl}/api/receptionist${path}`, { ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
    const data = await result.json()
    if (!result.ok) throw new Error(data.error || 'Unable to load receptionist')
    return data as T
  }, [token])
  useEffect(() => {
    if (tab !== 'Call locations') return
    const controller = new AbortController()
    void request<ReturnType<typeof summarizeCallLocations> & { month: string }>(`/location-stats?month=${encodeURIComponent(month)}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setLocations(result); setLocationError('') } })
      .catch(error => { if (!controller.signal.aborted) setLocationError(error instanceof Error ? error.message : 'Unable to load call locations') })
    return () => controller.abort()
  }, [request, month, tab, stats])
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const health = await request<Diagnostics>('/diagnostics', { signal })
      setError('')
      setDiagnostics(health)
      if (health.schemaReady) {
        const loadedSettings = await request<ReceptionistSettings>('/settings', { signal })
        setSettings(loadedSettings)
        setZipDraft(loadedSettings.serviceZips.join(', '))
        setPrimaryZipDraft(loadedSettings.northIndianapolis?.primaryZips.join(', ') || '')
        setCandidateZipDraft(loadedSettings.northIndianapolis?.candidateZips.join(', ') || '')
        setBoundaryDraft(loadedSettings.indianapolisBoundary ? JSON.stringify(loadedSettings.indianapolisBoundary, null, 2) : '')
        setBoundaryHash(loadedSettings.indianapolisBoundary ? await boundaryFingerprint(loadedSettings.indianapolisBoundary) : '')
        const loadedCalls = (await request<Call[]>('/calls?timeline=true', { signal })).filter(call => !deletedIds.current.has(call.id))
        setCalls(loadedCalls)
        if (!tabChosen.current) {
          tabChosen.current = true
          if (!loadedCalls.some(call => showCallInTab(call, 'Callbacks'))) setTab('Calls')
        }
        setAbandoned((await request<Call[]>('/abandoned?timeline=true', { signal })).filter(call => !deletedIds.current.has(call.id)))
        setStats(await request<Stats>('/stats', { signal }))
      }
    } catch (e) { if (!signal?.aborted) setError(e instanceof Error ? e.message : 'Unable to load receptionist') }
    finally { if (!signal?.aborted) setBusy(false) }
  }, [request])
  useEffect(() => {
    const controller = new AbortController()
    // Clear the previous authenticated user's history when the request identity changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBusy(true)
    setCalls([]); setAbandoned([])
    void load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => () => callbackRequest.current?.abort(), [])
  useEffect(() => {
    if (!diagnostics?.schemaReady) return
    const controller = new AbortController()
    let pending = false
    const timer = window.setInterval(async () => {
      if (pending || document.visibilityState === 'hidden') return
      pending = true
      try {
        const rows = await request<Call[]>('/calls?timeline=true', { signal: controller.signal })
        if (!controller.signal.aborted) {
          setCalls(rows.filter(call => !deletedIds.current.has(call.id)))
          setSelected(current => current ? rows.find(row => row.id === current.id) || current : null)
        }
      } catch { /* Keep the loaded history during a temporary network failure. */ }
      finally { pending = false }
    }, 15000)
    return () => { window.clearInterval(timer); controller.abort() }
  }, [request, diagnostics?.schemaReady])
  useEffect(() => { callbackRequest.current?.abort() }, [tab])
  // Loaded calls count as seen while someone is at this page: a CRM left open on a computer must not clear the number on the phone.
  const lastTouch = useRef(0)
  useEffect(() => {
    const touched = () => { lastTouch.current = Date.now() }
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'focus'] as const
    touched()
    events.forEach(name => window.addEventListener(name, touched, { passive: true }))
    return () => events.forEach(name => window.removeEventListener(name, touched))
  }, [])
  useEffect(() => {
    const newest = calls.reduce<Call | null>((last, call) => last && Date.parse(last.started_at) >= Date.parse(call.started_at) ? last : call, null)
    if (newest && document.visibilityState !== 'hidden' && Date.now() - lastTouch.current < 300000) onSeen?.(newest.id)
  }, [calls, onSeen])
  useEffect(() => {
    const controller = new AbortController()
    const refresh = () => { if (document.visibilityState !== 'hidden') void load(controller.signal) }
    const unsubscribe = onPushSync(detail => { if (detail?.event === 'receptionist_callback' || detail?.event === 'receptionist_call') refresh() })
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => { controller.abort(); unsubscribe(); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh) }
  }, [load])
  useEffect(() => {
    if (!callId) return
    const controller = new AbortController()
    void request<Call>(`/calls/${encodeURIComponent(callId)}`, { signal: controller.signal }).then(details => {
      if (controller.signal.aborted) return
      setTab('Calls')
      setSelected(details)
      setCallbackPhone(details.caller_phone || '')
    }).catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Unable to load callback') })
    return () => controller.abort()
  }, [callId, request])
  async function save() {
    setBusy(true); setError('')
    try {
      const indianapolisBoundary = validateAreaBoundary(boundaryDraft.trim() ? JSON.parse(boundaryDraft) : null)
      const parseZips = (draft: string) => draft.split(',').map(zip => zip.trim()).filter(Boolean)
      const northIndianapolis = { primaryZips: parseZips(primaryZipDraft), candidateZips: parseZips(candidateZipDraft) }
      const serviceZips = [...new Set([...parseZips(zipDraft), ...northIndianapolis.primaryZips, ...northIndianapolis.candidateZips])]
      const zipCoverage = Object.fromEntries(serviceZips.map(zip => [zip, zipCoverageStatus(settings, zip)]))
      const zipOnlyZips = settings.zipOnlyZips?.filter(zip => serviceZips.includes(zip))
      const saved = await request<ReceptionistSettings>('/settings', { method: 'PUT', body: JSON.stringify({ ...settings, zipOnlyZips, zipCoverage, northIndianapolis, indianapolisBoundary: indianapolisBoundary ?? null, serviceZips }) })
      setSettings(saved)
      setBoundaryHash(saved.indianapolisBoundary ? await boundaryFingerprint(saved.indianapolisBoundary) : '')
      setZipDraft(saved.serviceZips.join(', '))
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to save') }
    finally { setBusy(false) }
  }
  async function testPush() {
    if (!window.confirm('Send one test notification to your Android phone? No appointment will be created.')) return
    setBusy(true); setError('')
    try {
      const result = await request<{ status: string }>('/test-push', { method: 'POST', body: JSON.stringify({ confirmed: true }) })
      setPushResult(result.status === 'accepted' ? 'Accepted by Firebase. Check your phone.' : 'Delivery not confirmed. No automatic resend.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Notification check failed') }
    finally { setBusy(false) }
  }
  async function resolve(call: Call) {
    setBusy(true); setError('')
    try { await request(`/callbacks/${encodeURIComponent(call.id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) }); setSelected(null); await load() }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to resolve callback') }
    finally { setBusy(false) }
  }
  async function view(call: Call) {
    callbackRequest.current?.abort()
    const controller = new AbortController()
    callbackRequest.current = controller
    setSelected(call); setCallbackPhone(''); setError('')
    void listen(call)
    if (!call.callback_status) return
    try {
      const details = await request<{ phone: string }>(`/callbacks/${encodeURIComponent(call.id)}`, { signal: controller.signal })
      if (!controller.signal.aborted) setCallbackPhone(details.phone)
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Unable to load callback') }
  }
  async function listen(call: Call) {
    const sequence = ++audioRequest.current
    setAudio({ id: call.id, reason: 'Loading recording...' })
    try {
      const result = await request<{ available: boolean; url?: string; reason?: string }>(`/calls/${encodeURIComponent(call.id)}/recording`)
      if (sequence === audioRequest.current) setAudio({ id: call.id, url: result.available ? result.url : undefined, reason: result.reason })
    } catch { if (sequence === audioRequest.current) setAudio({ id: call.id, reason: 'Recording unavailable. Please try again.' }) }
  }
  async function removeConversation(call: Call) {
    if (deleting || !window.confirm('Delete this conversation and its recording permanently? Any related job and customer will be kept. This cannot be undone.')) return
    setDeleting(true); setError('')
    try {
      const result = await request<{ deleted: boolean }>(`/calls/${encodeURIComponent(call.id)}`, { method: 'DELETE', body: JSON.stringify({ confirmed: true }) })
      if (!result.deleted) throw new Error('Deletion was not confirmed. Please try again.')
      deletedIds.current.add(call.id)
      callbackRequest.current?.abort()
      ++audioRequest.current
      setAudio({ id: '' }); setCallbackPhone(''); setSelected(null)
      setCalls(items => items.filter(item => item.id !== call.id))
      setAbandoned(items => items.filter(item => item.id !== call.id))
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to delete conversation') }
    finally { setDeleting(false) }
  }
  const isCallTab = tab === 'Calls' || tab === 'Callbacks' || tab === 'Solicitations' || tab === 'Abandoned calls'
  const callGroups = groupCallsByDate((tab === 'Abandoned calls' ? abandoned : calls.filter(call => showCallInTab(call, tab))).filter(call => !dateFilter || callDate(call.started_at) === dateFilter))
  const waiting = calls.filter(call => showCallInTab(call, 'Callbacks')).length
  const openTab = (next: Tab) => { tabChosen.current = true; setTab(next); setSelected(null); setCallbackPhone(''); window.scrollTo({ top: 0 }) }
  const isMenu = tab === 'Emily settings'
  const firstCall = split && isCallTab && !busy && !deleting && !selected ? callGroups[0]?.calls[0] : undefined
  useEffect(() => { if (firstCall) void view(firstCall) }, [firstCall]) // eslint-disable-line react-hooks/exhaustive-deps
  const settingsTab = settingsTabs.find(item => item.tab === tab)
  return <section className={`receptionist-page${split && isCallTab ? ' with-detail' : ''}`} aria-label="Calls">
    <header className="page-title">
      {isCallTab ? null : <button type="button" className="ui-icon" data-calls-back aria-label={isMenu ? 'Back to calls' : 'Back to Emily settings'} onClick={() => openTab(isMenu ? waiting ? 'Callbacks' : 'Calls' : 'Emily settings')}><ArrowLeft size={22} /></button>}
      <h1>{isCallTab ? 'Calls' : isMenu ? 'Emily settings' : settingsTab?.title || tab}</h1>
      <button type="button" className="ui-icon" title="Refresh" aria-label="Refresh" disabled={busy} onClick={() => void load()}><RefreshCw size={20} /></button>
      {isCallTab ? <>
        <button type="button" className="ui-icon" title="Calls on a date" aria-label="Calls on a date" aria-expanded={dateOpen || Boolean(dateFilter)} onClick={() => { setDateOpen(!(dateOpen || dateFilter)); setDateFilter('') }}><CalendarDays size={22} /></button>
        <button type="button" className="ui-icon" title="Emily settings" aria-label="Emily settings" onClick={() => openTab('Emily settings')}><Settings size={22} /></button>
      </> : null}
    </header>
    {isCallTab ? <div className="receptionist-controls">
      <div className="ui-seg" role="group" aria-label="Which calls">{callTabs.map(item => <button type="button" key={item.tab} aria-pressed={tab === item.tab} onClick={() => openTab(item.tab)}>{item.label}{item.tab === 'Callbacks' && waiting ? ` ${waiting}` : ''}</button>)}</div>
      {dateOpen || dateFilter ? <div className="receptionist-date-controls"><input type="date" aria-label="Filter call date" value={dateFilter} onChange={e => setDateFilter(e.target.value)} /><button type="button" className="ui-btn small" onClick={() => setDateFilter(callDate())}>Today</button><button type="button" className="ui-btn small" onClick={() => { setDateFilter(''); setDateOpen(false) }}>All dates</button></div> : null}
    </div> : null}
    <div className="receptionist-body">
    {isMenu ? <div className="ui-items">{settingsTabs.map(item => <button type="button" className="ui-item" key={item.tab} onClick={() => openTab(item.tab)}>{item.icon}<span><strong>{item.title}</strong><small>{item.note}</small></span><ChevronRight size={20} /></button>)}</div> : null}
    {tab === 'Blocked Numbers' && <BlockedNumbers request={request} initialPhone={blockPhone} />}
    {tab === 'Call locations' && <section className="receptionist-locations" aria-label="Monthly call locations">
      <label>Month<input type="month" value={month} min="2000-01" max="2099-12" onChange={event => { if (event.target.value) { setMonth(event.target.value); setLocationError('') } }} /></label>
      {locationError ? <p role="alert">{locationError}</p> : locations?.month !== month ? <p role="status">Loading call locations...</p> : <>
        <h2>{locations.total} calls</h2>
        {!locations.total && <p>No calls this month</p>}
        <ul>{locations.cities.map(group => <li key={group.city}><div><strong>{group.city}</strong><strong>{group.calls}</strong></div>
          <ul>{group.zips.map(item => <li key={item.zip}><span>{item.zip}</span><span>{item.calls}</span></li>)}</ul>
        </li>)}</ul>
      </>}
    </section>}
    {tab === 'VIP Call Transfer' && <ReceptionistVip request={request} />}
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Loading…</p>}
    {diagnostics && !diagnostics.schemaReady && <p role="status">Setup pending · Database migration not applied</p>}
    {tab === 'Dashboard' && <><p className="ui-tag complete receptionist-state">{diagnostics?.environmentEnabled && settings.enabled ? (settings.testMode ? 'Test mode' : 'Live mode') : 'Disabled'}</p>
      <dl className="receptionist-metrics"><div><dt>Total calls</dt><dd>{stats?.total_calls ?? '...'}</dd></div><div><dt>Booked calls</dt><dd>{stats?.booked_calls ?? '...'}</dd></div><div><dt>Pending callbacks</dt><dd>{stats?.pending_callbacks ?? '...'}</dd></div><div><dt>Recorded call cost</dt><dd>{cost(stats?.recorded_cost_cents)}</dd><small>{stats ? `${stats.priced_calls} of ${stats.total_calls} calls priced` : ''}</small></div><div><dt>Retell connection</dt><dd>{diagnostics?.lastSignedCallAt ? 'Call received' : 'Not verified'}</dd></div><div><dt>Mean call median latency</dt><dd>{stats?.mean_call_median_latency_ms == null ? 'Not reported' : `${Math.round(Number(stats.mean_call_median_latency_ms))} ms`}</dd></div></dl></>}
    {isCallTab && <div className="receptionist-calls">
      {!busy && !callGroups.length && <p className="ui-none">{tab === 'Callbacks' ? 'Nobody is waiting for a call' : 'No calls'}</p>}
      {callGroups.map(group => { const heading = dayHeading(group.date, callDate()); return <section key={group.date}>
        <h2 className="schedule-day-heading">{group.date === callDate() ? 'Today' : heading.name}<span>{heading.date}</span></h2>
        <div className="ui-items">{group.calls.map(call => <button type="button" className="ui-item receptionist-call-card" aria-current={(split && call.id === selectedId) || undefined} key={call.id} onClick={() => void view(call)}>
          <span>
            <strong>{call.customer || 'Unknown caller'}</strong>
            <small>{call.caller_phone || (call.phone_last_four ? `Ending in ${call.phone_last_four}` : 'Number not provided')}</small>
            {tab !== 'Calls' && call.reason ? <small>{call.reason}</small> : null}
            <small>{new Date(call.started_at).toLocaleTimeString('en-US', { timeZone: callTimeZone, hour: 'numeric', minute: '2-digit' })}{duration(call) ? `, ${duration(call)}` : ''}{call.channel === 'web' ? ', website voice booking' : ''}</small>
            {call.callback_status === 'pending' && call.consent_source !== 'confirmed_callback_tool' ? <small>Did not clearly ask for a call back, check first</small> : null}
          </span>
          <span className="receptionist-call-tags">
            <span className={`ui-tag ${callTone(call)}`}>{callResult(call)}</span>
            {call.support_category && call.support_category !== 'business_solicitation' ? <span className={`ui-tag${call.support_category === 'missed_visit' ? ' owe' : ''}`}>{call.support_category.replaceAll('_', ' ')}</span> : null}
          </span>
        </button>)}</div>
      </section> })}
      {selected && <dialog ref={detailDialog} className="receptionist-detail-screen" aria-labelledby="receptionist-detail-title" data-disable-swipe-back
        onCancel={event => { if (deleting) event.preventDefault(); else setSelected(null) }}
        onTouchStart={event => {
          // Android emits alexNativeBackSwipe; don't also close from touchend.
          if (Capacitor.isNativePlatform() || deleting || event.touches.length !== 1 || (event.target as HTMLElement).closest('audio, button, a, input')) { swipeStart.current = null; return }
          const touch = event.touches[0]
          swipeStart.current = { x: touch.clientX, y: touch.clientY, time: Date.now() }
        }}
        onTouchCancel={() => { swipeStart.current = null }}
        onTouchEnd={event => {
          const start = swipeStart.current
          swipeStart.current = null
          const touch = event.changedTouches[0]
          if (!deleting && start && touch && touch.clientX - start.x >= 80 && Math.abs(touch.clientY - start.y) < 50 && Date.now() - start.time < 1200) setSelected(null)
        }}>
        <header>{split ? null : <button type="button" className="ui-icon" autoFocus disabled={deleting} data-receptionist-detail-back aria-label="Back to calls" title="Back to calls" onClick={() => setSelected(null)}><ArrowLeft size={22} /></button>}<span>{selected.channel === 'web' ? 'Website voice booking' : 'Phone call with Emily'}</span><span className={`ui-tag ${callTone(selected)}`}>{callResult(selected)}</span></header>
        <section className="receptionist-detail-content">
          <h2 id="receptionist-detail-title">{selected.customer || selected.caller_phone || 'Call details'}</h2>
          <p className="ui-none">{[callbackPhone || selected.caller_phone, selected.started_at && new Date(selected.started_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: callTimeZone }), duration(selected)].filter(Boolean).join(', ')}</p>
          <p className="receptionist-summary">{selected.summary || 'No summary'}</p>{selected.reason && <p className="receptionist-summary">{selected.reason}</p>}
          <div className="receptionist-recording">
            {audio.id === selected.id && audio.url ? <audio key={selected.id} controls preload="metadata" src={audio.url} aria-label="Call recording" onError={() => setAudio({ id: selected.id, reason: 'Unable to play recording. Please retry.' })} /> : <><p role="status">{audio.id === selected.id ? audio.reason : 'Recording'}</p><button type="button" className="ui-btn" onClick={() => void listen(selected)}><Headset size={18} /> Listen to recording</button></>}
          </div>
          <div className="receptionist-actions">
            {(callbackPhone || selected.caller_phone) && <a className={`ui-btn${selected.callback_status === 'pending' ? ' go' : ''}`} href={`tel:${callbackPhone || selected.caller_phone}`}><Phone size={19} />Call back</a>}
            {selected.job_id && onOpenJob && <button type="button" className="ui-btn" onClick={() => { setSelected(null); onOpenJob(selected.job_id!) }}><ClipboardList size={19} />Open order</button>}
            {selected.job_id && onOpenCustomer && <button type="button" className="ui-btn" onClick={() => { setSelected(null); onOpenCustomer(selected.job_id!) }}><UserRound size={19} />Open client</button>}
          </div>
          {error && <p role="alert">{error}</p>}
          {selected.callback_status === 'pending' && <button type="button" className="ui-line" disabled={busy} onClick={() => void resolve(selected)}><Check size={22} /><span>{selected.callback_kind === 'abandoned' ? 'Resolve follow-up' : 'Mark as handled'}<small>Removes it from Call back</small></span></button>}
          {selected.location && (callLocationMap(selected.location)
            ? <a className="ui-line" href={callLocationMap(selected.location)!} target="_blank" rel="noopener noreferrer"><MapPin size={22} aria-hidden="true" /><span>{[selected.location.city, selected.location.zip].filter(Boolean).join(', ') || 'Location not provided'}<small>Open the ZIP area on the map</small></span></a>
            : <p className="ui-line"><MapPin size={22} aria-hidden="true" /><span>{[selected.location.city, selected.location.zip].filter(Boolean).join(', ') || 'Location not provided'}</span></p>)}
          {selected.channel !== 'web' && selected.caller_phone && <><CallNumberBlock key={selected.caller_phone} phone={selected.caller_phone} request={request}/><button type="button" className="ui-line" onClick={() => { setBlockPhone(selected.caller_phone || ''); openTab('Blocked Numbers') }}><History size={22} /><span>Number history</span></button></>}
          <button type="button" className="ui-line receptionist-delete-button" disabled={deleting || busy} onClick={() => void removeConversation(selected)}><Trash2 size={22} aria-hidden="true" /><span>{deleting ? 'Deleting...' : 'Delete conversation'}<small>The order and the client stay</small></span></button>
          <details><summary>Technical details</summary><dl className="ui-totals"><div><dt>Call cost</dt><dd>{cost(selected.cost_cents)}</dd></div><div><dt>Median response latency</dt><dd>{selected.latency_ms == null ? 'Not reported' : `${Math.round(Number(selected.latency_ms))} ms`}</dd></div></dl></details>
        </section>
      </dialog>}</div>}
    {(tab === 'Settings' || tab === 'Service area') && <form className="receptionist-form" onSubmit={e => { e.preventDefault(); void save() }}>
      {tab === 'Settings' ? <>
      <label className="receptionist-toggle"><input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })} /> {settings.testMode ? 'Enable test agent' : 'Enable agent'}</label>
      <fieldset><legend>Appliances</legend>{defaultReceptionistSettings.appliances.map(appliance => <label className="receptionist-toggle" key={appliance}><input type="checkbox" checked={settings.appliances.includes(appliance)} onChange={e => setSettings({ ...settings, appliances: e.target.checked ? [...settings.appliances, appliance] : settings.appliances.filter(a => a !== appliance) })} />{appliance}</label>)}</fieldset>
      <label>Public phone<input type="tel" value={settings.publicPhone} onChange={e => setSettings({ ...settings, publicPhone: e.target.value })} /></label>
      <label>Separate transfer phone<input type="tel" value={settings.transferPhone} onChange={e => setSettings({ ...settings, transferPhone: e.target.value })} /></label>
      <label>Approved diagnostic fee<small>The diagnostic service call is $89. After diagnosis, the technician provides a repair quote. The fee is waived only if you approve that quote before the same visit ends, even if the repair is completed later. If you approve after that visit ends, the $89 is not refunded or credited toward the repair.</small><input maxLength={120} value={settings.diagnosticFee} onChange={e => setSettings({ ...settings, diagnosticFee: e.target.value })} /></label>
      <label className="receptionist-toggle"><input type="checkbox" checked={settings.suspectedSealedSystemDiagnostic} onChange={e => setSettings({ ...settings, suspectedSealedSystemDiagnostic: e.target.checked })} /> Allow diagnostic for suspected sealed-system issue</label>
      </> : <>
      <label>Service ZIP codes<textarea rows={3} value={zipDraft} onChange={e => setZipDraft(e.target.value)} /></label>
      {!!settings.zipOnlyZips?.length && <p>ZIP-only approval: {settings.zipOnlyZips.join(', ')}. No geographic verification.</p>}
      <fieldset><legend>ZIP coverage</legend>{[...new Set([...zipDraft.split(','), ...primaryZipDraft.split(','), ...candidateZipDraft.split(',')].map(zip => zip.trim()).filter(zip => /^\d{5}$/.test(zip)))].sort().map(zip => <label key={zip}>{zip}<select aria-label={`Coverage ${zip}`} value={zipCoverageStatus(settings, zip)} onChange={e => setSettings({ ...settings, zipCoverage: { ...settings.zipCoverage, [zip]: e.target.value as ZipCoverage } })}><option value="full">Full coverage</option><option value="partial">Partial - verify boundary</option><option value="manual">Owner review</option></select></label>)}</fieldset>
      <details className="ui-disclosure"><summary>Indianapolis service boundary</summary><fieldset>
        <label>North Indianapolis primary ZIP codes<input value={primaryZipDraft} onChange={e => setPrimaryZipDraft(e.target.value)} /></label>
        <label>North Indianapolis candidate ZIP codes<input value={candidateZipDraft} onChange={e => setCandidateZipDraft(e.target.value)} /></label>
        <p>Geographic authority: owner-approved North Indianapolis screenshot</p>
        <p>{boundaryDraft.trim() ? 'Boundary draft saved separately from release approval' : 'Boundary pending confirmation. North Indianapolis: manual address review.'}</p>
        <label>Reviewed boundary geometry (WGS84 JSON)<textarea rows={8} value={boundaryDraft} onChange={e => setBoundaryDraft(e.target.value)} spellCheck={false} /></label>
        <label>Import boundary<input type="file" accept=".json,.geojson,application/json" onChange={async e => {
          const file = e.target.files?.[0]
          if (!file) return
          try {
            if (file.size > 60000) throw new Error('Boundary file exceeds 60 KB')
            const boundary = validateAreaBoundary(JSON.parse(await file.text()))
            if (!boundary) throw new Error('Boundary is empty')
            setBoundaryDraft(JSON.stringify(boundary, null, 2)); setError('')
          } catch (error) { setError(error instanceof Error ? error.message : 'Invalid boundary') }
          e.target.value = ''
        }} /></label>
        <p>Automatic booking requires a separately approved boundary release.</p>
        {boundaryHash && <output style={{ overflowWrap: 'anywhere' }}>Saved boundary SHA-256: {boundaryHash}</output>}
      </fieldset></details>
      </>}
      <button type="submit" className="ui-btn go" disabled={busy || !diagnostics?.schemaReady}><Save size={18} /> Save settings</button>
    </form>}
    {tab === 'Diagnostics' && diagnostics && <dl className="receptionist-diagnostics">{[['Database', diagnostics.schemaReady ? 'Ready' : 'Not ready'], ['Environment gate', diagnostics.environmentEnabled ? 'Enabled' : 'Disabled'], ['Retell configuration', diagnostics.lastSignedCallAt ? 'Signed call verified' : diagnostics.retellConfigured ? 'Configured; connection not verified' : 'Incomplete'], ['Automatic booking', diagnostics.bookingEnabled ? 'Enabled' : 'Disabled'], ['SMS', diagnostics.smsEnabled ? 'Enabled' : 'Disabled'], ['Provider recording', diagnostics.providerRecordingVerified ? (diagnostics.recordingsEnabled ? 'Enabled' : 'Disabled') : 'Not verified'], ['Live verification', diagnostics.liveVerification]].map(([label, status]) => <div key={label}><dt>{label}</dt><dd>{status}</dd></div>)}</dl>}
    {tab === 'Diagnostics' && diagnostics?.schemaReady && <div><button type="button" className="ui-btn wide" disabled={busy || Boolean(pushResult)} onClick={() => void testPush()}><Bell size={18} /> Test notification</button>{pushResult && <p role="status">{pushResult}</p>}</div>}
    </div>
  </section>
}
