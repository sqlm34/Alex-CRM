// Two-way link between the CRM and Workiz (Developer API v2).
//   CRM -> Workiz: every active order is copied as a Workiz job; a new time or a cancellation follows it.
//   Workiz -> CRM: every open Workiz job from today on becomes a CRM order; a new time or a cancellation follows it.
//   Such orders are never enrolled in booking notifications, so the CRM sends the client nothing about them.
//   Workiz time that is not a CRM order (time off, jobs left for the owner to look at) becomes ordinary "Workiz"
//   time-off rows, which the website, Emily, MCP and manual orders already respect.
//   Time off entered in the CRM is copied to Workiz as time off for the whole team.
// Inert until WORKIZ_API_KEY exists and the owner chooses a mode with POST /api/workiz-sync.
// Never log the key, request bodies or Workiz error text.
import { formatTime, parseServiceWindows, timeMinutes } from '../shared/serviceWindows'
import { customerDescription, singleZipAddress } from '../shared/booking-text'
import { postalLocation } from '../shared/receptionist-postal'
import { isBlockedClient } from './blockedClients'

export type WorkizEnv = { WORKIZ_API_KEY?: string; RESEND_API_KEY?: string; INVOICE_FROM_EMAIL?: string; BOOKING_NOTIFY_EMAIL?: string }
export type Sql = { query(text: string, values?: unknown[]): Promise<Record<string, unknown>[]> }
export type WorkizMode = 'off' | 'observe' | 'live'
type Interval = { start: number; end: number }
type Order = { id: string; customer: string; phone: string; email: string | null; address: string; appliance: string; issue: string; date: string; window: string; status: string }
type Link = { job_id: string; workiz_id: string | null; origin: string; state: string; pushed_key: string | null; attempts: number; due: string; quiet: string; alerted: string; present: string }
export type WorkizJob = {
  id: string; serialId?: number; name?: string | null; status?: string; date?: string | null; endDate?: string | null; isAllDay?: boolean; isScheduled?: boolean
  description?: string | null; jobType?: { name?: string } | null
  clientInfo?: { firstName?: string; lastName?: string; companyName?: string; email?: string; primaryPhone?: string; secondaryPhone?: string; addressDetails?: Record<string, unknown> } | null
  team?: { id: string }[]
}
export type WorkizTimeOff = { id: string; startDate?: string; endDate?: string; status?: string; details?: string | null; isAllDay?: boolean }
type TimeOff = { date: string; window: string | null }
export type WorkizApi = { call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<any> }
/** An alert that can't be sent must not stop the sync; it is tried again on the next failure. */
async function notify(alert: SyncDeps['alert'], subject: string, text: string) {
  if (!alert) return false
  try { await alert(subject, text); return true } catch { console.error('Workiz alert failed'); return false }
}
export type SyncDeps = { api: WorkizApi; now?: () => Date; alert?: (subject: string, text: string) => Promise<void> }

const timeZone = 'America/Indianapolis'
const horizonDays = 60
const writesPerRun = 3 // keeps one run well inside the Worker subrequest limit
const timeOffWritesPerRun = 5
const importsPerRun = 5
const lookupsPerRun = 3
const timeOffMarker = 'CRM time off '
const blockPrefix = 'workiz:'
const closedPrefix = 'workiz:closed:'
const pageSize = 100
const maxPages = 5

export class WorkizError extends Error {
  status: number
  detail: string
  constructor(status: number, detail = '') { super(`workiz_http_${status}`); this.status = status; this.detail = detail }
}

export function workizApi(key: string, fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init)): WorkizApi {
  return {
    async call(method, path, body) {
      const response = await fetcher(`https://api.workiz.com/crm/api${path}`, {
        method, redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      if (!response.ok) throw new WorkizError(response.status, text.slice(0, 200))
      return text ? JSON.parse(text) : null
    },
  }
}

// ---------- time ----------
export function businessDate(now: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
}
/** Workiz documents "YYYY-MM-DD HH:mm:ss" in the account's own time; an explicit UTC offset is converted. */
export function workizTime(value: unknown): { date: string; minutes: number } | null {
  const text = String(value ?? '').trim()
  const local = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/)
  if (local) return { date: local[1], minutes: Number(local[2]) * 60 + Number(local[3]) }
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/.test(text) || Number.isNaN(Date.parse(text))) return null
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(text))
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? ''
  return { date: `${part('year')}-${part('month')}-${part('day')}`, minutes: Number(part('hour')) * 60 + Number(part('minute')) }
}
function clock(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`
}
function intervals(window: string): Interval[] {
  return parseServiceWindows(window).map(value => {
    const [start, end] = value.split(' - ').map(timeMinutes)
    return { start: start!, end: end! }
  })
}
function busyTime(job: WorkizJob): (Interval & { date: string }) | null {
  if (job.isScheduled === false) return null
  const start = workizTime(job.date)
  if (!start) return null
  if (job.isAllDay) return { date: start.date, start: 0, end: 1439 }
  const end = workizTime(job.endDate)
  // An unreadable or next-day end keeps the rest of the day busy instead of freeing it.
  return { date: start.date, start: start.minutes, end: end && end.date === start.date && end.minutes > start.minutes ? end.minutes : 1439 }
}
function overlaps(a: Interval, b: Interval) { return a.start < b.end && b.start < a.end }

/** Workiz busy time minus time that CRM orders already hold, so an order never conflicts with its own copy. */
export function workizBlocks(jobs: WorkizJob[], orders: Pick<Order, 'date' | 'window' | 'status'>[], timeOff: (Interval & { date: string })[] = []) {
  const byDate = new Map<string, Interval[]>()
  for (const { date, start, end } of timeOff) byDate.set(date, [...(byDate.get(date) ?? []), { start, end }])
  for (const job of jobs) {
    const busy = busyTime(job)
    if (busy && busy.end > busy.start) byDate.set(busy.date, [...(byDate.get(busy.date) ?? []), { start: busy.start, end: busy.end }])
  }
  const blocks: { date: string; window: string }[] = []
  for (const [date, list] of byDate) {
    const merged: Interval[] = []
    for (const next of list.sort((a, b) => a.start - b.start)) {
      const last = merged[merged.length - 1]
      if (last && next.start <= last.end) last.end = Math.max(last.end, next.end)
      else merged.push({ ...next })
    }
    let free = merged
    for (const order of orders) {
      if (order.date !== date || !isActive(order.status)) continue
      for (const taken of intervals(order.window)) {
        free = free.flatMap(item => overlaps(item, taken)
          ? [{ start: item.start, end: taken.start }, { start: taken.end, end: item.end }].filter(part => part.end > part.start)
          : [item])
      }
    }
    for (const item of free) blocks.push({ date, window: `${formatTime(item.start)} - ${formatTime(item.end)}` })
  }
  return blocks
}

/**
 * An order closed in the CRM is still open in Workiz. Its time stays taken for everybody else until the visit begins,
 * in a row that names the order, so the owner can open that same order again (getBookedBookingWindows in worker/index.ts).
 * After the visit began nobody can book it anyway, so no row is left on the schedule.
 */
export function closedOrderBlocks(jobs: WorkizJob[], orders: Pick<Order, 'id' | 'date' | 'window' | 'status'>[], links: Map<string, Pick<Link, 'workiz_id'>>, now: Date) {
  const owners = new Map(orders.filter(order => order.status === 'complete' && links.get(order.id)?.workiz_id).map(order => [links.get(order.id)!.workiz_id!, order.id]))
  const time = workizTime(now.toISOString())!
  const others: WorkizJob[] = []
  const held = new Map<string, { date: string; window: string; owners: string[] }>()
  for (const job of jobs) {
    const owner = owners.get(job.id)
    if (!owner) { others.push(job); continue }
    const busy = busyTime(job)
    if (!busy || busy.date < time.date || (busy.date === time.date && busy.start <= time.minutes)) continue
    for (const block of workizBlocks([job], orders)) {
      const key = `${block.date}|${block.window}`
      held.set(key, { ...block, owners: [...(held.get(key)?.owners ?? []), owner] })
    }
  }
  return { others, blocks: [...held.values()] }
}

// ---------- time off ----------
/** Splits one Workiz time off into days; declined requests hold no time. */
export function timeOffDays(item: WorkizTimeOff, from: string, until: string) {
  const start = workizTime(item.startDate), end = workizTime(item.endDate)
  if (!start || item.status === 'declined') return []
  const lastDate = end && end.date >= start.date ? end.date : start.date
  const days: (Interval & { date: string })[] = []
  for (let date = start.date < from ? from : start.date; date <= lastDate && date <= until; date = addDays(date, 1)) {
    const day = { date, start: item.isAllDay || date > start.date ? 0 : start.minutes, end: item.isAllDay || !end || date < lastDate ? 1439 : Math.min(end.minutes, 1439) }
    if (day.end > day.start) days.push(day)
  }
  return days
}
const timeOffKey = (item: TimeOff) => `${timeOffMarker}${item.date} ${item.window ?? 'all day'}`

export function planTimeOff(crm: TimeOff[], workiz: WorkizTimeOff[], today: string, until: string) {
  const wanted = new Map(crm.map(item => [timeOffKey(item), item]))
  const own = workiz.filter(item => String(item.details ?? '').startsWith(timeOffMarker))
  const foreign = workiz.filter(item => !own.includes(item)).flatMap(item => timeOffDays(item, today, until))
  const present = new Set(own.map(item => String(item.details)))
  // Alex may have closed the same time in Workiz himself; then a copy would only be noise.
  const covered = (item: TimeOff) => (item.window ? intervals(item.window) : [{ start: 0, end: 1439 }])
    .every(part => foreign.some(day => day.date === item.date && day.start <= part.start && day.end >= part.end))
  return {
    foreign,
    add: [...wanted].filter(([key, item]) => !present.has(key) && !covered(item)).map(([details, item]) => ({ details, item })),
    remove: own.filter(item => (workizTime(item.startDate)?.date ?? '') >= today && !wanted.has(String(item.details))),
  }
}

// ---------- orders ----------
function isActive(status: string) { return status !== 'complete' && status !== 'canceled' }
const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '').slice(-10)
const marker = (id: string) => `CRM order ${id}`
const orderKey = (order: Pick<Order, 'date' | 'window'>) => `${order.date}|${order.window}`

function schedule(order: Pick<Order, 'date' | 'window'>) {
  const list = intervals(order.window)
  if (!list.length) throw new WorkizError(422, 'The order has no valid time')
  // Several windows in one order hold the whole span, so Workiz can't sell the middle of it.
  return { date: `${order.date} ${clock(list[0].start)}`, endDate: `${order.date} ${clock(Math.max(...list.map(item => item.end)))}` }
}

export function parseAddress(value: string) {
  let rest = singleZipAddress(value).replace(/,?\s+(?:USA|US|United States(?: of America)?)\s*$/i, '').trim()
  const postal = rest.match(/[,\s]+(\d{5})(?:-\d{4})?$/)
  if (!postal) throw new WorkizError(422, 'The address has no ZIP')
  const zipCode = postal[1]
  rest = rest.slice(0, postal.index).replace(/[,\s]+(?:IN|Indiana)\.?$/i, '').trim()
  const known = postalLocation(zipCode)?.city
  const parts = rest.split(',').map(part => part.trim()).filter(Boolean)
  const last = parts[parts.length - 1] ?? ''
  let city = parts.length > 1 && !/\d|^(?:apt|apartment|unit|suite|ste|#)/i.test(last) ? parts.pop()! : ''
  let address = parts.join(', ')
  if (!city && known) {
    city = known
    if (address.toLowerCase().endsWith(` ${known.toLowerCase()}`)) address = address.slice(0, -known.length).trim()
  }
  if (!city || !address) throw new WorkizError(422, 'The address has no city or street')
  return { address, city, zipCode }
}

const jobPhones = (job: WorkizJob) => [job.clientInfo?.primaryPhone, job.clientInfo?.secondaryPhone].map(digits).filter(phone => phone.length === 10)
const jobClient = (job: WorkizJob) => [job.clientInfo?.firstName, job.clientInfo?.lastName].map(part => String(part ?? '').trim()).filter(Boolean).join(' ')
const plainName = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
function sameClient(order: Pick<Order, 'phone' | 'customer'>, job: WorkizJob) {
  const name = plainName(order.customer ?? '')
  return jobPhones(job).includes(digits(order.phone)) || (name !== '' && name === plainName(jobClient(job)))
}
const markedOrder = (job: WorkizJob) => String(job.description ?? '').split(/\r?\n/).map(line => line.trim().match(/^CRM order (\S+)$/)?.[1]).find(Boolean)

/** Finds a job that is already the same visit: our own marker first, then same client, day and overlapping time. */
export function findCopy(order: Order, jobs: WorkizJob[], used: Set<string>) {
  const own = jobs.find(job => markedOrder(job) === order.id)
  if (own) return own
  return jobs.find(job => {
    if (used.has(job.id) || !sameClient(order, job)) return false
    const busy = busyTime(job)
    return busy?.date === order.date && intervals(order.window).some(item => overlaps(item, busy))
  })
}

export function workizJobBody(order: Order, jobTypeId: string, region: { country: string; state: string }) {
  const [firstName, ...lastName] = order.customer.trim().split(/\s+/)
  const { address, city, zipCode } = parseAddress(order.address)
  return {
    ...schedule(order), name: order.appliance, jobTypeId,
    description: `${customerDescription(order.issue ?? '')}\n\n${marker(order.id)}`.trim(),
    clientInfo: {
      firstName: firstName || 'Client', lastName: lastName.join(' '), primaryPhone: digits(order.phone),
      ...(order.email ? { email: order.email } : {}),
      addressDetails: { country: region.country, state: region.state, city, zipCode, address },
    },
  }
}

// "refrig" on purpose: the account's own job type is spelled "Refrigirator repair".
const applianceKinds: [RegExp, string][] = [[/dish\s*washer/i, 'Dishwasher repair'], [/washer|washing/i, 'Washer repair'], [/dryer/i, 'Dryer repair'],
  [/oven|range|stove|cooktop/i, 'Oven repair'], [/refrig|fridge|freezer|ice\s*maker/i, 'Refrigerator repair']]
const applianceKind = (text: unknown) => applianceKinds.find(([pattern]) => pattern.test(String(text ?? '')))?.[1]

export function chooseJobType(types: { id: string; name: string }[], appliance: string) {
  const wanted = appliance.split(' + ')[0].trim().toLowerCase()
  const word = wanted.split(/\s+/)[0]
  const kind = applianceKind(wanted)
  return (types.find(type => type.name.trim().toLowerCase() === wanted)
    ?? types.find(type => kind && applianceKind(type.name) === kind)
    ?? types.find(type => word && type.name.toLowerCase().includes(word))
    ?? types.find(type => /repair|service/i.test(type.name)) ?? types[0])?.id
}

// ---------- Workiz jobs that become orders ----------
/** The visit time for the CRM. A job without a usable end gets two hours; the rest of that day stays held as "Workiz" time. */
export function importSlot(job: WorkizJob): (Interval & { date: string }) | null {
  const busy = busyTime(job)
  if (!busy) return null
  if (job.isAllDay) return { date: busy.date, start: 540, end: 1020 }
  const end = workizTime(job.endDate)
  const known = end && end.date === busy.date && end.minutes > busy.start
  return { ...busy, end: known ? busy.end : Math.min(busy.start + 120, 1439) }
}
const slotWindow = (slot: Interval) => `${formatTime(slot.start)} - ${formatTime(slot.end)}`
const slotKey = (slot: Interval & { date: string }) => `${slot.date}|${slotWindow(slot)}`
function sameTime(order: Pick<Order, 'date' | 'window'>, slot: Interval & { date: string }) {
  const list = intervals(order.window)
  return order.date === slot.date && list.length > 0 && list[0].start === slot.start && Math.max(...list.map(item => item.end)) === slot.end
}

export function applianceName(job: WorkizJob) {
  for (const text of [job.jobType?.name, job.name, job.description]) {
    const kind = applianceKind(text)
    if (kind) return kind
  }
  return String(job.jobType?.name || job.name || 'Appliance repair').trim()
}

/** Whatever Workiz knows is carried over; a missing phone or address never keeps a visit out of the CRM. */
export function crmOrder(job: WorkizJob, slot: Interval & { date: string }) {
  const place = job.clientInfo?.addressDetails ?? {}
  const text = (key: string) => String(place[key] ?? '').trim()
  const unit = text('unit')
  const state = text('state').replace(/^indiana$/i, 'IN')
  const phone = jobPhones(job)[0]
  const lat = Number(place.latitude), lng = Number(place.longitude)
  const located = lat > 24 && lat < 50 && lng > -125 && lng < -66
  return {
    customer: jobClient(job) || String(job.clientInfo?.companyName ?? '').trim() || 'Workiz client',
    phone: phone ? `+1${phone}` : String(job.clientInfo?.primaryPhone ?? '').trim(),
    email: String(job.clientInfo?.email ?? '').trim() || null,
    address: [text('address'), unit && (/^\d*[a-z]?$/i.test(unit) ? `Unit ${unit}` : unit), text('city'), `${state} ${text('zipCode')}`.trim()].filter(Boolean).join(', '),
    appliance: applianceName(job), issue: String(job.description ?? '').trim(),
    details: `From Workiz${job.serialId ? `, job ${job.serialId}` : ''}`,
    service_date: slot.date, service_window: slotWindow(slot), lat: located ? lat : null, lng: located ? lng : null,
  }
}

/** 'done': already finished in the CRM. 'unclear': the CRM may hold this same visit at another time, so a person has to look. */
export function importDecision(job: WorkizJob, slot: Interval & { date: string }, visits: Order[], linked: Set<string>, wasUnclear: boolean): 'import' | 'done' | 'unclear' {
  const near = visits.filter(visit => visit.date === slot.date && sameClient(visit, job))
  const open = near.filter(visit => !linked.has(visit.id))
  const overlapping = (visit: Order) => intervals(visit.window).some(item => overlaps(item, slot))
  if (open.some(visit => visit.status === 'complete' && overlapping(visit))) return 'done'
  if (open.some(visit => isActive(visit.status) || (visit.status === 'canceled' && overlapping(visit)))) return 'unclear'
  return wasUnclear && near.some(visit => isActive(visit.status)) ? 'unclear' : 'import'
}

const newOrderId = () => `J-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`

/** Order and link are written by one statement, so a crash can leave neither half. Returns nothing if the visit appeared meanwhile. */
async function insertOrder(sql: Sql, job: WorkizJob, slot: Interval & { date: string }) {
  const id = newOrderId()
  const order = crmOrder(job, slot)
  const [row] = await sql.query(`with link as (
      insert into workiz_links(job_id,workiz_id,origin,state,pushed_key)
      select $1::text,$2::text,'imported','linked',$3::text
      where exists(select 1 from workiz_sync_settings where mode='live')
        and not exists(select 1 from jobs j where left(j.service_date::text,10)=$4::text and coalesce(j.status,'') not in('complete','canceled')
          and right(regexp_replace(j.phone,'[^0-9]','','g'),10)=$5::text and not exists(select 1 from workiz_links l where l.job_id=j.id))
      on conflict do nothing returning job_id
    )
    insert into jobs(id,customer,phone,email,address,appliance,issue,details,job_text,service_date,service_window,status,invoice,paid,
      finance_items,payments,model_photo_attachments,lat,lng,created_by_user_id,booking_source)
    select link.job_id,o.customer,o.phone,o.email,o.address,o.appliance,o.issue,o.details,'',o.service_date,o.service_window,'scheduled',0,false,
      '[]'::jsonb,'[]'::jsonb,'[]'::jsonb,o.lat,o.lng,null,null
    from link cross join jsonb_to_record($6::jsonb) as o(customer text,phone text,email text,address text,appliance text,issue text,details text,
      service_date date,service_window text,lat double precision,lng double precision)
    returning id`, [id, job.id, slotKey(slot), slot.date, jobPhones(job)[0] ?? 'none', JSON.stringify(order)])
  return row ? { id, customer: order.customer, phone: order.phone, email: order.email, address: order.address, appliance: order.appliance,
    issue: order.issue, date: slot.date, window: order.service_window, status: 'scheduled' } satisfies Order : undefined
}

/** Changes the CRM order only if nobody changed it in the CRM since the link last looked. */
async function followOrder(sql: Sql, order: Order, slot: (Interval & { date: string }) | 'canceled') {
  const [row] = slot === 'canceled'
    ? await sql.query(`with changed as (
        update jobs set status='canceled' where id=$1 and left(service_date::text,10)=$2 and service_window=$3 and status in('new','scheduled')
          and coalesce(paid,false)=false and coalesce(jsonb_array_length(payments),0)=0 returning id
      )
      update workiz_links set pushed_key='canceled', updated_at=now() where job_id in(select id from changed) returning job_id`, [order.id, order.date, order.window])
    : await sql.query(`with changed as (
        update jobs set service_date=$4::date, service_window=$5 where id=$1 and left(service_date::text,10)=$2 and service_window=$3
          and status not in('complete','canceled') returning id
      )
      update workiz_links set pushed_key=$6, updated_at=now() where job_id in(select id from changed) returning job_id`,
    [order.id, order.date, order.window, slot.date, slotWindow(slot), slotKey(slot)])
  return Boolean(row)
}

// ---------- Workiz reads ----------
async function listAll(api: WorkizApi, path: string) {
  const items: any[] = []
  for (let page = 1; page <= maxPages; page++) {
    const result = await api.call('GET', `${path}${path.includes('?') ? '&' : '?'}pageSize=${pageSize}&page=${page}`)
    if (!Array.isArray(result?.data)) throw new WorkizError(502, 'Unexpected list')
    items.push(...result.data)
    if (!result.hasMore) return items
  }
  // An incomplete list must never free time in the CRM.
  throw new WorkizError(502, 'Too many pages')
}
function region(jobs: WorkizJob[]) {
  // Reuse the spelling this account already stores ("IN" or "Indiana", "US" or "United States").
  const sample = jobs.map(job => job.clientInfo?.addressDetails).find(item => item?.country && /^in(?:diana)?$/i.test(String(item.state ?? '')))
  return { country: String(sample?.country ?? 'US'), state: String(sample?.state ?? 'IN') }
}
async function technician(api: WorkizApi, jobs: WorkizJob[]) {
  const counts = new Map<string, number>()
  for (const job of jobs) for (const member of job.team ?? []) counts.set(member.id, (counts.get(member.id) ?? 0) + 1)
  const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (usual) return usual
  const users = await listAll(api, '/v2/users')
  return users.length === 1 ? String(users[0].id) : undefined
}

// ---------- storage ----------
export async function ensureWorkizTables(sql: Sql) {
  await sql.query(`create table if not exists workiz_sync_settings(
    singleton boolean primary key default true check(singleton),
    mode text not null default 'off' check(mode in('off','observe','live')),
    lease_until timestamptz, last_run_at timestamptz, last_ok_at timestamptz, failing_since timestamptz,
    failure_alerted_at timestamptz, last_error text, summary text)`)
  await sql.query(`create table if not exists workiz_links(
    job_id text primary key, workiz_id text unique, origin text not null check(origin in('created','matched','imported')),
    state text not null check(state in('creating','assigning','linked')), pushed_key text, attempts integer not null default 0,
    next_attempt_at timestamptz not null default now(), last_error text, alerted_at timestamptz,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now())`)
  await sql.query('insert into workiz_sync_settings(singleton) values(true) on conflict do nothing')
}

export async function setWorkizMode(sql: Sql, mode: WorkizMode) {
  await ensureWorkizTables(sql)
  await sql.query('update workiz_sync_settings set mode=$1, failing_since=null, failure_alerted_at=null, last_error=null, summary=null where singleton', [mode])
  // Only live mode may hold CRM time. Links stay, so switching back on never copies an order twice.
  if (mode !== 'live') await sql.query("delete from availability_blocks where id like 'workiz:%'")
}

export async function workizStatus(sql: Sql) {
  try { return await readStatus(sql) } catch (error) {
    if ((error as { code?: string })?.code === '42P01') return { mode: 'off', summary: null, waiting: [] } // never switched on yet
    throw error
  }
}
async function readStatus(sql: Sql) {
  const [settings] = await sql.query(`select mode, last_run_at::text, last_ok_at::text, last_error, summary from workiz_sync_settings where singleton`)
  const waiting = await sql.query(`select job_id, state, attempts::text, last_error from workiz_links where state<>'linked' or last_error is not null order by updated_at desc limit 20`)
  return { ...settings, summary: settings?.summary ? JSON.parse(String(settings.summary)) : null, waiting }
}

async function begin(sql: Sql, link: string) {
  // The next try is booked before the call, so a crash can't loop. 5, 15, then 60 minutes.
  const [row] = await sql.query(`update workiz_links set attempts=attempts+1, updated_at=now(),
    next_attempt_at=now()+case when attempts=0 then interval '4 minutes' when attempts=1 then interval '14 minutes' else interval '59 minutes' end
    where job_id=$1 returning attempts::text`, [link])
  return Number(row?.attempts ?? 1)
}
async function settle(sql: Sql, link: string, pushedKey: string) {
  await sql.query(`update workiz_links set pushed_key=$2, attempts=0, next_attempt_at=now(), last_error=null, alerted_at=null, updated_at=now() where job_id=$1`, [link, pushedKey])
}

// ---------- one run ----------
export async function syncWorkiz(sql: Sql, deps: SyncDeps, minimumGapSeconds = 0) {
  const [settings] = await sql.query(`update workiz_sync_settings set lease_until=now()+interval '3 minutes', last_run_at=now()
    where singleton and mode<>'off' and (lease_until is null or lease_until<now())
      and (last_run_at is null or last_run_at<=now()-make_interval(secs=>$1::int)) returning mode, summary`, [minimumGapSeconds])
  if (!settings) return { skipped: true as const }
  try {
    const before = settings.summary ? JSON.parse(String(settings.summary)) as Checked : {}
    const summary = await run(sql, deps, settings.mode === 'live', { unclear: before.unclear ?? [], told: before.told ?? [] })
    await sql.query(`update workiz_sync_settings set lease_until=null, last_ok_at=now(), failing_since=null, failure_alerted_at=null, last_error=null, summary=$1 where singleton`, [JSON.stringify(summary)])
    return { skipped: false as const, ...summary }
  } catch (error) {
    const code = error instanceof WorkizError ? error.message : 'sync_error'
    const [row] = await sql.query(`update workiz_sync_settings set lease_until=null, failing_since=coalesce(failing_since,now()), last_error=$1
      where singleton returning case when failure_alerted_at is null and failing_since<now()-interval '25 minutes' then 'yes' else 'no' end as alert`, [code])
    if (row?.alert === 'yes' && await notify(deps.alert, 'CRM and Workiz are not connected', `The link with Workiz has not worked for about half an hour (${code}). New orders are not being copied. Until it is fixed, check both calendars by hand.`)) {
      await sql.query('update workiz_sync_settings set failure_alerted_at=now() where singleton')
    }
    throw error
  }
}

/** Jobs a person has to look at, and those the owner was already told about. */
type Checked = { unclear?: string[]; told?: string[] }
async function run(sql: Sql, { api, now = () => new Date(), alert }: SyncDeps, live: boolean, before: Required<Checked>) {
  const today = businessDate(now())
  const range = `dateProperty=date&dateOperator=between&date=${today}_${addDays(today, horizonDays)}`
  let jobs = await listAll(api, `/v2/jobs?isOpen=true&${range}`) as WorkizJob[]
  jobs = jobs.filter(job => job?.id && !/^(?:canceled|done)$/i.test(job.status ?? ''))
  const visits = await sql.query(`select j.id, j.customer, j.phone, j.email, j.address, j.appliance, j.issue,
      left(j.service_date::text,10) as date, j.service_window as window, coalesce(j.status,'') as status
    from jobs j where left(j.service_date::text,10)>=$1 order by j.service_date, j.id`, [today]) as Order[]
  const links = new Map((await sql.query(`select job_id, workiz_id, origin, state, pushed_key, attempts::text,
      case when next_attempt_at<=now() then 'yes' else 'no' end as due, case when updated_at<now()-interval '2 minutes' then 'yes' else 'no' end as quiet, case when alerted_at is null then 'no' else 'yes' end as alerted,
      case when exists(select 1 from jobs j where j.id=l.job_id) then 'yes' else 'no' end as present from workiz_links l`) as Link[]).map(link => [link.job_id, link]))
  const orders = visits.filter(order => isActive(order.status) || links.has(order.id))
  const linked = new Set([...links.values()].flatMap(link => link.workiz_id ? [link.job_id] : []))
  const used = new Set([...links.values()].flatMap(link => link.workiz_id ? [link.workiz_id] : []))
  const summary = { workizOpen: jobs.length, matched: 0, created: 0, moved: 0, canceled: 0, failed: 0, waiting: 0, blocks: 0, timeOffAdded: 0, timeOffRemoved: 0, timeOffPending: 0, pending: [] as string[],
    imported: 0, refused: 0, followed: 0, pendingImport: [] as string[], unclear: [] as string[], told: [] as string[] }
  let writes = 0
  let types: { id: string; name: string }[] | undefined
  let tech: string | undefined

  const attempt = async (order: Pick<Order, 'id' | 'date' | 'window'> & { customer?: string }, work: () => Promise<void>) => {
    writes++
    const attempts = await begin(sql, order.id)
    try { await work() } catch (error) {
      summary.failed++
      const problem = error instanceof WorkizError ? error : new WorkizError(0)
      await sql.query('update workiz_links set last_error=$2 where job_id=$1', [order.id, `${problem.message} ${problem.detail}`.trim()])
      // A refused order won't fix itself; a passing outage gets three tries first.
      const refused = problem.status >= 400 && problem.status < 500 && ![401, 403, 408, 429].includes(problem.status)
      if ((refused || attempts >= 3) && links.get(order.id)?.alerted !== 'yes' && await notify(alert, 'An order did not reach Workiz', `${order.customer ?? 'Order'} (${order.id}), ${order.date}, ${order.window}. Please put it into Workiz by hand.\nReason: ${problem.detail || problem.message}`)) {
        await sql.query('update workiz_links set alerted_at=now() where job_id=$1', [order.id])
      }
      if ([401, 403, 429].includes(problem.status)) throw problem
    }
  }

  // Orders that came from Workiz follow a new time or a cancellation made there, unless the CRM side was changed too.
  // Two quiet minutes after a write keep an old Workiz answer from undoing it.
  let lookups = 0
  let closed: WorkizJob[] | undefined
  for (const order of orders) {
    const link = links.get(order.id)
    if (link?.origin !== 'imported' || !isActive(order.status) || link.pushed_key !== orderKey(order) || link.quiet !== 'yes') continue
    let job = jobs.find(item => item.id === link.workiz_id)
    let gone = false
    if (!job) {
      closed ??= await listAll(api, `/v2/jobs?isOpen=false&${range}`) as WorkizJob[]
      job = closed.find(item => item.id === link.workiz_id)
      if (!job) { // moved far away, or deleted
        if (lookups++ >= lookupsPerRun) continue
        try { job = await api.call('GET', `/v2/jobs/${encodeURIComponent(link.workiz_id!)}`) as WorkizJob }
        catch (error) { if (error instanceof WorkizError && error.status === 404) gone = true; else throw error }
      }
      if (!gone && /^done$/i.test(job?.status ?? '')) continue
      gone ||= /^canceled$/i.test(job?.status ?? '')
    }
    const slot = gone ? 'canceled' as const : job ? importSlot(job) : null
    if (!slot || (slot !== 'canceled' && (slot.date < today || sameTime(order, slot)))) continue
    if (!live) { summary.pendingImport.push(link.workiz_id!); continue }
    if (!await followOrder(sql, order, slot)) continue
    summary.followed++
    if (slot === 'canceled') { order.status = 'canceled'; link.pushed_key = 'canceled' }
    else { order.date = slot.date; order.window = slotWindow(slot); link.pushed_key = slotKey(slot) }
  }

  // First recognise visits that are in both systems, then bring Workiz visits in, and only then copy orders out.
  for (const order of orders) {
    if (linked.has(order.id) || !isActive(order.status)) continue
    const copy = findCopy(order, jobs, used)
    if (!copy) continue
    summary.matched++
    used.add(copy.id)
    linked.add(order.id)
    if (live) await sql.query(`insert into workiz_links(job_id,workiz_id,origin,state,pushed_key) values($1,$2,'matched','linked',$3)
      on conflict(job_id) do update set workiz_id=excluded.workiz_id, state='linked', pushed_key=excluded.pushed_key, attempts=0, last_error=null, alerted_at=null, updated_at=now()`, [order.id, copy.id, orderKey(order)])
  }
  const imports: { job: WorkizJob; slot: Interval & { date: string } }[] = []
  for (const job of jobs) {
    if (used.has(job.id) || markedOrder(job)) continue
    const slot = importSlot(job)
    if (!slot || slot.date < today) continue
    if (live && await isBlockedClient(sql, jobPhones(job), String(job.clientInfo?.email ?? ''))) {
      // Workiz can't refuse a client when they book, so the job is canceled here and never becomes a CRM order.
      try { await cancel(job.id) } catch (error) {
        if (error instanceof WorkizError && [401, 403, 429].includes(error.status)) throw error
        summary.failed++
        continue // its time stays held; the next run tries again
      }
      summary.refused++
      await notify(alert, 'A blocked client booked in Workiz', `${jobClient(job) || 'A blocked client'} booked in Workiz for ${slot.date}, ${slotWindow(slot)}. The Workiz job was canceled and the time is free again. If you entered this job yourself, unblock the number in the CRM (Calls, Emily settings, Blocked numbers) first and enter it again.`)
      continue
    }
    const decision = importDecision(job, slot, visits, linked, before.unclear.includes(job.id))
    if (decision === 'import') imports.push({ job, slot })
    if (decision !== 'unclear') continue
    // Both times stay taken until a person decides. The email goes out once and is tried again if it could not be sent.
    summary.unclear.push(job.id)
    if (before.told.includes(job.id) || (live && await notify(alert, 'Please check one client', `${jobClient(job) || 'A client'} is in Workiz on ${slot.date}, ${slotWindow(slot)}, and in the CRM on the same day at another time or as canceled. It may be the same visit, so it was not copied into the CRM. Both times stay closed for booking. Cancel the one that is wrong. If the Workiz visit is right and is still not in the CRM after ten minutes, add it there by hand.`))) summary.told.push(job.id)
  }
  // Remembered before anything is copied out, so a run that breaks off later can't take the same visit for a new one.
  if (live && summary.unclear.length) await sql.query('update workiz_sync_settings set summary=$1 where singleton', [JSON.stringify(summary)])
  for (const { job, slot } of imports) {
    if (!live || summary.imported >= importsPerRun) { summary.pendingImport.push(job.id); continue }
    const order = await insertOrder(sql, job, slot)
    if (!order) { summary.pendingImport.push(job.id); continue }
    orders.push(order)
    used.add(job.id)
    linked.add(order.id)
    summary.imported++
  }

  for (const order of orders) {
    const link = links.get(order.id)
    const active = isActive(order.status)
    if (!link?.workiz_id) {
      if (!active || linked.has(order.id)) continue // linked: matched or imported in this same run
      if (link && link.due !== 'yes') { summary.waiting++; continue }
      if (!live || writes >= writesPerRun) { summary.pending.push(order.id); continue }
      if (!link) await sql.query("insert into workiz_links(job_id,origin,state) values($1,'created','creating') on conflict do nothing", [order.id])
      await attempt(order, async () => {
        types ??= await listAll(api, '/v2/jobtypes?disabled=false')
        const typeId = chooseJobType(types!, order.appliance)
        if (!typeId) throw new WorkizError(422, 'Workiz has no job types')
        const created = await api.call('POST', '/v2/jobs', workizJobBody(order, typeId, region(jobs)))
        if (!created?.id) throw new WorkizError(502, 'No job id returned')
        await sql.query("update workiz_links set workiz_id=$2, state='assigning', pushed_key=$3 where job_id=$1", [order.id, created.id, orderKey(order)])
        used.add(created.id)
        summary.created++
        await assign(created.id)
        await settle(sql, order.id, orderKey(order))
        await sql.query("update workiz_links set state='linked' where job_id=$1", [order.id])
      })
      continue
    }
    const target = active ? orderKey(order) : order.status === 'canceled' ? 'canceled' : link.pushed_key
    const assigning = link.state === 'assigning' && active
    if (target === link.pushed_key && !assigning) continue
    if (link.due !== 'yes') { summary.waiting++; continue }
    if (!live || writes >= writesPerRun) { summary.pending.push(order.id); continue }
    await attempt(order, async () => {
      if (target === 'canceled') await cancel(link.workiz_id!)
      else if (target !== link.pushed_key) {
        const time = schedule(order)
        await api.call('PUT', `/v2/jobs/${encodeURIComponent(link.workiz_id!)}`, { ...time, ...(link.pushed_key === 'canceled' ? { status: 'Submitted' } : {}) })
        jobs = jobs.map(job => job.id === link.workiz_id ? { ...job, ...time, isAllDay: false } : job)
        summary.moved++
      }
      if (assigning) await assign(link.workiz_id!)
      await settle(sql, order.id, target!)
      await sql.query("update workiz_links set state='linked' where job_id=$1", [order.id])
    })
  }
  // An order deleted from the CRM cancels only the copy that this link made itself.
  for (const link of links.values()) {
    if (link.present === 'yes' || !link.workiz_id || link.pushed_key === 'canceled' || link.origin !== 'created' || (link.pushed_key ?? '') < today) continue
    if (link.due !== 'yes') { summary.waiting++; continue }
    if (!live || writes >= writesPerRun) { summary.pending.push(link.job_id); continue }
    const [date, window] = String(link.pushed_key).split('|')
    await attempt({ id: link.job_id, date, window }, async () => { await cancel(link.workiz_id!); await settle(sql, link.job_id, 'canceled') })
  }

  const until = addDays(today, horizonDays)
  const daysOff = await sql.query(`select left(blocked_date::text,10) as date, case when all_day then null else service_window end as window
    from availability_blocks where id not like 'workiz:%' and blocked_date::date between $1::date and $2::date order by blocked_date`, [today, until]) as TimeOff[]
  const away = await listAll(api, `/v2/timeoff?baseDate=${encodeURIComponent(`${addDays(today, -31)} 00:00:00`)}&timeline=next`) as WorkizTimeOff[]
  const plan = planTimeOff(daysOff.map(item => ({ date: item.date, window: item.window || null })), away, today, until)
  const changes = [
    ...plan.remove.map(item => async () => { await api.call('DELETE', `/v2/timeoff/${encodeURIComponent(item.id)}`); summary.timeOffRemoved++ }),
    ...plan.add.map(({ details, item }) => async () => {
      const time = item.window ? schedule({ date: item.date, window: item.window }) : { date: `${item.date} 00:00:00`, endDate: `${item.date} 23:59:00` }
      await api.call('POST', '/v2/timeoff', { techId: '-1', startDate: time.date, endDate: time.endDate, status: 'approved', reason: 'Company Added', details, isAllDay: !item.window })
      summary.timeOffAdded++
    }),
  ]
  const allowed = live ? timeOffWritesPerRun : 0
  summary.timeOffPending = Math.max(0, changes.length - allowed)
  let timeOffError: unknown
  for (const change of changes.slice(0, allowed)) {
    try { await change() } catch (error) { timeOffError = error; break }
  }

  const { others, blocks: closedBlocks } = closedOrderBlocks(jobs, orders, links, now())
  const blocks = workizBlocks(others, orders, plan.foreign)
  summary.blocks = blocks.length + closedBlocks.length
  if (live) await saveBlocks(sql, blocks, closedBlocks)
  // CRM time is already protected at this point; a time-off copy that keeps failing raises the general alert.
  if (timeOffError) throw timeOffError
  return summary

  async function assign(id: string) {
    tech ??= await technician(api, jobs)
    if (!tech) throw new WorkizError(422, 'Could not tell which technician to assign')
    await api.call('POST', `/v2/jobs/${encodeURIComponent(id)}/team`, { technitionId: tech, isPrimary: true }) // spelled this way by Workiz
  }
  async function cancel(id: string) {
    try { await api.call('PUT', `/v2/jobs/${encodeURIComponent(id)}`, { status: 'Canceled' }) }
    catch (error) { if (!(error instanceof WorkizError && error.status === 404)) throw error }
    jobs = jobs.filter(job => job.id !== id)
    summary.canceled++
  }
}

async function saveBlocks(sql: Sql, blocks: { date: string; window: string }[], closed: { date: string; window: string; owners: string[] }[]) {
  // The table holds one row per day and window, and somebody else's visit comes before a closed order.
  const taken = new Set(blocks.map(block => `${block.date}|${block.window}`))
  const wanted = JSON.stringify([
    ...blocks.map(block => ({ id: `${blockPrefix}${block.date}:${block.window}`, ...block })),
    ...closed.filter(block => !taken.has(`${block.date}|${block.window}`))
      .map(({ date, window, owners }) => ({ id: `${closedPrefix}${date}:${window}|${[...owners].sort().join('|')}|`, date, window })),
  ])
  await sql.query(`delete from availability_blocks where id like 'workiz:%'
    and id not in(select value->>'id' from jsonb_array_elements($1::jsonb))`, [wanted])
  await sql.query(`insert into availability_blocks(id,blocked_date,service_window,all_day,reason)
    select value->>'id',(value->>'date')::date,value->>'window',false,'Workiz' from jsonb_array_elements($1::jsonb)
    where exists(select 1 from workiz_sync_settings where mode='live') on conflict do nothing`, [wanted])
}

// ---------- Worker hooks ----------
async function ownerEmail(env: WorkizEnv, subject: string, text: string) {
  if (!env.RESEND_API_KEY || !env.INVOICE_FROM_EMAIL) throw new Error('alert_email_unavailable')
  const response = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.INVOICE_FROM_EMAIL, to: [env.BOOKING_NOTIFY_EMAIL || 'alexeasyrepair@gmail.com'], subject: `[Workiz] ${subject}`, text }) })
  if (!response.ok) throw new Error('alert_email_failed')
}

export async function safelySyncWorkiz(sql: Sql, env: WorkizEnv, minimumGapSeconds = 0) {
  if (!env.WORKIZ_API_KEY) return
  try {
    await syncWorkiz(sql, { api: workizApi(env.WORKIZ_API_KEY), alert: (subject, text) => ownerEmail(env, subject, text) }, minimumGapSeconds)
  } catch (error) {
    // Before the owner first chooses a mode the tables don't exist yet; that is simply "off".
    if ((error as { code?: string })?.code === '42P01') return
    console.error('Workiz sync failed:', error instanceof WorkizError ? error.message : 'sync_error')
  }
}

/** Requests that change an order sync right after it; requests that read free time refresh Workiz at most once a minute. */
export function workizTrigger(method: string, path: string): 'change' | 'refresh' | null {
  if (method === 'OPTIONS' || method === 'HEAD') return null
  if (method !== 'GET' && (/^\/api\/jobs(?:\/[^/]+)?$/.test(path) || path === '/api/public/bookings' || /^\/api\/availability-blocks(?:\/[^/]+)?$/.test(path) || path.endsWith('/tools/createBooking'))) return 'change'
  // An order made or canceled through ChatGPT or Claude syncs from its own notice (worker/index.ts), whichever page or tool it came from.
  if (path === '/api/public/booking/availability' || (method === 'POST' && (path === '/mcp' || path === '/mcp/claude')) || path.endsWith('/tools/checkAvailability')) return 'refresh'
  return null
}

export function queueWorkizSync(request: Request, env: WorkizEnv, ctx: { waitUntil(promise: Promise<unknown>): void }, sql: () => Sql) {
  if (!env.WORKIZ_API_KEY) return
  const trigger = workizTrigger(request.method, new URL(request.url).pathname)
  if (!trigger) return
  ctx.waitUntil((trigger === 'change' ? new Promise(resolve => setTimeout(resolve, 4000)) : Promise.resolve())
    .then(() => safelySyncWorkiz(sql(), env, trigger === 'change' ? 0 : 60)))
}
