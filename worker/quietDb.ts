// Lets the database fall asleep between visits: the five-minute run opens it only when there is something to do.
// It runs in full, exactly as before, when
//   - anything was changed through the CRM, the website, Emily or a connector in the last 15 minutes (a connector that only asks changes nothing),
//   - Workiz shows a visit or time off that the last full run has not seen,
//   - a client message, a Workiz copy or a Nestwise event is due,
//   - the last full run was an hour ago, or anything about this check is unknown or fails.
// Notes are two small objects in the private storage; they hold times and one fingerprint, no client data.
type Store = { get(key: string): Promise<{ text(): Promise<string> } | null>; put(key: string, value: string): Promise<unknown> }
export type QuietEnv = { ATTACHMENTS_BUCKET?: unknown; WORKIZ_API_KEY?: string; QUIET_DB?: string }
type Sql = { query(text: string, values?: unknown[]): Promise<Record<string, unknown>[]> }
type Item = Record<string, unknown> & { jobType?: { name?: unknown } | null }
type Api = { call(method: 'GET', path: string): Promise<{ data?: unknown; hasMore?: unknown } | null> }
type Waits = { waitUntil(promise: Promise<unknown>): void }
type State = { ranAt: number; nextAt: number; busyUntil: number; seen: string }

const minute = 60000
const afterChange = 15 * minute
const atLeastEvery = 60 * minute
const slack = minute // the schedule may start a few seconds early
const stateKey = 'system/quiet-db/state.json'
const changeKey = 'system/quiet-db/change.json'
const horizonDays = 60 // the same days as the Workiz link
const store = (env: QuietEnv) => env.ATTACHMENTS_BUCKET as Store | undefined

// ---------- changes ----------
let noted = 0
const connector = ['/mcp', '/mcp/claude']
/** Presence and sign-in calls write nothing that the five-minute run looks at; a connector answers only POST. */
export function changesSomething(method: string, path: string) {
  return !['GET', 'HEAD', 'OPTIONS'].includes(method) && !path.startsWith('/api/auth/') && (method === 'POST' || !connector.includes(path))
}
/** Claude and ChatGPT open a connector and ask for its tools many times a day. Only a tool call can save something, and not these. */
const askingTools = ['getBusinessInfo', 'getServices', 'getBusinessPolicies', 'checkServiceArea', 'getAvailableSlots']
export function onlyAsks(call: unknown): boolean {
  if (Array.isArray(call)) return call.every(onlyAsks)
  const { method, params } = (call ?? {}) as { method?: unknown; params?: { name?: unknown } | null }
  return typeof method === 'string' && (method !== 'tools/call' || askingTools.includes(String(params?.name)))
}
async function readCall(copy: Request): Promise<unknown> {
  const reader = copy.body!.getReader(), decoder = new TextDecoder()
  let text = '', size = 0
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length
    if (size > 32768) { await reader.cancel(); return null }
    text += decoder.decode(part.value, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}
export function noteChange(request: Request, env: QuietEnv, ctx: Waits, now = Date.now()) {
  const bucket = store(env), path = new URL(request.url).pathname
  if (!bucket || !changesSomething(request.method, path) || now - noted < minute) return
  const note = () => {
    if (now - noted < minute) return
    noted = now
    console.log('Quiet database: change,', path.split('/').slice(1, 3).join('/')) // never an order, a client or a link
    const save = () => bucket.put(changeKey, JSON.stringify({ at: now }))
    return save().catch(save).then(() => undefined, () => { noted = 0; console.error('Quiet database: change not noted') })
  }
  if (!connector.includes(path) || !request.body) return void ctx.waitUntil(Promise.resolve(note()))
  ctx.waitUntil(readCall(request.clone()).then(onlyAsks, () => false).then(asks => asks ? undefined : note()))
}

// ---------- Workiz, read without the database ----------
const day = (now: number, days = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Indianapolis', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now + days * 1440 * minute))
async function list(api: Api, path: string) {
  const items: Item[] = []
  for (let page = 1; page <= 5; page++) {
    const result = await api.call('GET', `${path}&pageSize=100&page=${page}`)
    if (!Array.isArray(result?.data)) throw new Error('unexpected_list')
    items.push(...result.data as Item[])
    if (!result.hasMore) return items
  }
  throw new Error('too_many_pages')
}
/** One fingerprint of everything the link reads from Workiz; order of the lists does not matter. */
export async function workizSeen(api: Api, now: number) {
  const from = day(now)
  const jobs = await list(api, `/v2/jobs?isOpen=true&dateProperty=date&dateOperator=between&date=${from}_${day(now, horizonDays)}`)
  const away = await list(api, `/v2/timeoff?baseDate=${encodeURIComponent(`${day(now, -31)} 00:00:00`)}&timeline=next`)
  const rows = [
    ...jobs.map(job => JSON.stringify(['job', job?.id, job?.status, job?.date, job?.endDate, job?.isAllDay, job?.isScheduled, job?.name, job?.description, job?.jobType?.name, job?.clientInfo])),
    ...away.map(item => JSON.stringify(['off', item?.id, item?.status, item?.startDate, item?.endDate, item?.isAllDay, item?.details])),
  ].sort()
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode([from, ...rows].join('\n')))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

// ---------- what is due ----------
/** The earliest moment the next full run is needed. Throws when it can't tell. */
export async function nextDue(sql: Sql, calendar: boolean, workizStarted: number | null) {
  const times: number[] = []
  const add = (value: unknown) => { if (value !== null && value !== undefined) times.push(Number(value) * 1000) }
  // Only messages that can still be sent; older revisions of a visit never are.
  const [message] = await sql.query(`select extract(epoch from min(greatest(o.due_at,o.next_attempt_at)))::float8 as at
    from booking_notification_outbox o join booking_notification_subscriptions s on s.job_id=o.job_id and s.revision=o.revision
    where o.sent_at is null and o.suppressed_at is null and o.attempts<8 and (o.kind<>'calendar' or $1::boolean)`, [calendar])
  add(message?.at)
  // Events that are due but were not taken wait for the owner's review, so only later ones count.
  const [schema] = await sql.query("select to_regclass('nestwise_integration.outbox')::text as found")
  if (schema?.found) {
    const [event] = await sql.query(`select extract(epoch from min(case when status='leased' then lease_until else next_attempt_at end))::float8 as at
      from nestwise_integration.outbox where status in('pending','leased') and attempts<12
        and case when status='leased' then lease_until else next_attempt_at end>now()`)
    add(event?.at)
  }
  if (workizStarted === null) return { at: Math.min(Infinity, ...times), workizOk: true, workizBusy: false }
  const [link] = await sql.query(`select mode, summary, failing_since is not null as failing,
      extract(epoch from last_ok_at)::float8 as ok from workiz_sync_settings where singleton`)
  const [retry] = await sql.query(`select extract(epoch from min(next_attempt_at))::float8 as at from workiz_links
    where next_attempt_at>now() and (attempts>0 or state<>'linked')`)
  add(retry?.at)
  const summary = link?.summary ? JSON.parse(String(link.summary)) : {}
  const left = link?.mode === 'live' && Boolean(summary.pending?.length || summary.pendingImport?.length || summary.timeOffPending)
  return { at: Math.min(Infinity, ...times), workizOk: link?.mode === 'off' || (!link?.failing && Number(link?.ok ?? 0) * 1000 >= workizStarted), workizBusy: left }
}

// ---------- the gate ----------
const read = async (bucket: Store, key: string) => { const item = await bucket.get(key); return item ? JSON.parse(await item.text()) : null }
/** Why the full run is needed, or an empty string when the database may sleep on. */
export function reason(state: State | null, change: { at: number } | null, seen: string | null, now: number) {
  if (!state || ![state.ranAt, state.nextAt, state.busyUntil].every(Number.isFinite) || state.ranAt > now + 5 * minute) return 'no notes'
  if (change && !(now - change.at >= afterChange)) return 'changed'
  if (now < state.busyUntil) return 'still busy'
  if (now >= state.nextAt) return 'due'
  if (now + slack >= state.ranAt + atLeastEvery) return 'hourly'
  if (seen !== null && seen !== state.seen) return 'Workiz'
  return ''
}
/**
 * Called first in the scheduled run. Returns null when nothing has to be done; otherwise the context to run with,
 * which notes after the run when the next one is needed. Any doubt means: run as always.
 */
export async function openQuietly<C extends Waits>(env: QuietEnv, ctx: C, sql: () => Sql, api: ((key: string) => Api) | null, calendar: boolean, clock = Date.now): Promise<C | null> {
  const bucket = store(env)
  if (!bucket || env.QUIET_DB === 'off') return ctx
  const started = clock()
  let state: State | null = null, seen: string | null = null, why: string
  try {
    const [saved, change] = await Promise.all([read(bucket, stateKey), read(bucket, changeKey)])
    state = saved
    if (env.WORKIZ_API_KEY && api) seen = await workizSeen(api(env.WORKIZ_API_KEY), started)
    why = reason(state, change, seen, started)
  } catch { why = 'check failed'; seen = null }
  if (!why) return null
  const waits: Promise<unknown>[] = []
  const wrapped = { ...ctx, waitUntil: (promise: Promise<unknown>) => { waits.push(promise); ctx.waitUntil(promise) } } as C
  const finish = async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
    for (let done = 0; done < waits.length;) { const batch = waits.slice(done); done = waits.length; await Promise.allSettled(batch) }
    try {
      const linked = Boolean(env.WORKIZ_API_KEY)
      const due = await nextDue(sql(), calendar, linked ? started : null)
      // Without a good look at Workiz, or with work left over, the next run is a full one again.
      const again = (linked && (seen === null || !due.workizOk)) || due.workizBusy
      const moved = Boolean(seen && state?.seen !== seen)
      const next: State = { ranAt: started, nextAt: again ? started : Math.min(due.at, started + atLeastEvery), seen: seen ?? '',
        busyUntil: moved ? started + 11 * minute : 0 }
      await bucket.put(stateKey, JSON.stringify(next))
      console.log('Quiet database: full run,', why)
    } catch (error) {
      console.error('Quiet database: staying awake,', (error as Error)?.name || 'error')
      await bucket.put(stateKey, '{}').catch(() => undefined)
    }
  }
  ctx.waitUntil(finish())
  return wrapped
}
