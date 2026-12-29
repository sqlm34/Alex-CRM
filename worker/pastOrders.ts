// Orders that were finished in Workiz before the CRM existed. A read-only history shown in the client's card.
// They live in their own table on purpose: a row in `jobs` would count in statistics, go to Nestwise, be copied back to
// Workiz as a visit and reach notifications. Nothing here writes to `jobs` or to Workiz, and nothing messages anyone.
type HistorySql = { query: (query: string, params?: unknown[]) => Promise<unknown> }
type Row = Record<string, unknown>
type PastOrder = {
  id: string; number: string; client_number: string; customer: string; phone: string; address: string; service_date: string; service_window: string
  name: string; job_type: string; status: string; description: string; notes: unknown; items: unknown; payments: unknown; tags: unknown
  total: number | string; due: number | string; link: string
}
type CrmOrder = { id: string; service_date: string; status: string }

const historyPageSize = 100
const list = (value: unknown) => (Array.isArray(value) ? value : []) as Row[]
const word = (value: unknown, limit = 200) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '').replace(/\s+/g, ' ').trim().slice(0, limit)
const money = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100

export function historyPhone(value: unknown) {
  const digits = String(value ?? '').replace(/\D/g, '')
  const phone = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return phone.length === 10 && !/^0+$/.test(phone) ? phone : ''
}

/** Workiz keeps descriptions and notes as rich text; the CRM shows plain lines. */
export function plainText(value: unknown) {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  return String(value ?? '').replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(?:#(\d{1,6})|([a-z]+));/gi, (all, code, name) => code ? String.fromCodePoint(Math.min(Number(code), 0x10ffff)) : entities[String(name).toLowerCase()] ?? all)
    .split(/\r?\n/).map(line => line.replace(/\s+/g, ' ').trim()).filter((line, index, lines) => line || (index > 0 && lines[index - 1])).join('\n').trim().slice(0, 8000)
}

const clockText = (value: string) => {
  const [hours, minutes] = value.split(':').map(Number)
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}
/** Workiz gives the account's own time as "YYYY-MM-DD HH:mm:ss". */
function visit(job: Row) {
  const read = (value: unknown) => String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/)
  const start = read(job.date), end = read(job.endDate)
  if (!start) return null
  return { date: start[1], window: job.isAllDay === true ? 'All day' : end && end[1] === start[1] && end[2] > start[2] ? `${clockText(start[2])} - ${clockText(end[2])}` : clockText(start[2]) }
}

export function pastOrderRow(job: Row) {
  const time = visit(job), client = (job.clientInfo ?? {}) as Row, place = (client.addressDetails ?? {}) as Row
  const uuid = word(job.uuid, 40)
  const state = word(place.state, 40).replace(/^indiana$/i, 'IN')
  return {
    source_id: word(job.serialId, 40), source_uuid: /^[A-Za-z0-9]+$/.test(uuid) ? uuid : '', client_number: word(client.serialId, 40),
    customer: [client.firstName, client.lastName].map(part => word(part)).filter(Boolean).join(' ') || word(client.companyName) || 'No name',
    phone: word(client.primaryPhone, 40), phone_digits: historyPhone(client.primaryPhone), phone2_digits: historyPhone(client.secondaryPhone), email: word(client.email),
    address: [word(place.address), word(place.unit), word(place.city), `${state} ${word(place.zipCode, 12)}`.trim()].filter(Boolean).join(', '),
    service_date: time?.date ?? '', service_window: time?.window ?? '', name: word(job.name), job_type: word((job.jobType as Row | null)?.name), status: word(job.status, 40),
    description: plainText(job.description),
    notes: list(job.notes).map(note => ({ text: plainText(note.note), date: word(note.timestamp, 19) })).filter(note => note.text),
    items: list(job.lineItems).map(item => ({ name: word(item.name), description: plainText(item.description).slice(0, 600), quantity: Number(item.quantity) || 0, total: money(item.total) })),
    // The confirmation code of a payment is not kept: nobody needs it here.
    payments: list(job.payments).filter(payment => payment.status !== 'failed').map(payment => ({ date: word(payment.date, 19), amount: money(payment.amount), type: word(payment.type, 40), pending: payment.status === 'pending' })),
    tags: list(job.tags).map(tag => word(tag.name, 60)).filter(Boolean),
    total: money(job.totalPrice), due: money(job.amountDue),
  }
}

export async function ensurePastOrders(sql: HistorySql) {
  await sql.query(`create table if not exists crm_past_orders (
    id text primary key, source text not null, source_id text not null, source_uuid text not null default '', client_number text not null default '',
    customer text not null, phone text not null default '', phone_digits text not null default '', phone2_digits text not null default '',
    email text not null default '', address text not null default '', service_date date not null, service_window text not null default '',
    name text not null default '', job_type text not null default '', status text not null default '', description text not null default '',
    notes jsonb not null default '[]', items jsonb not null default '[]', payments jsonb not null default '[]', tags jsonb not null default '[]',
    total numeric(12,2) not null default 0, due numeric(12,2) not null default 0,
    import_batch text not null, created_at timestamptz not null default now(), unique (source, source_id)
  )`)
}

/** Reads one page of Workiz jobs by visit date and adds those before today. Only reads from Workiz; adding twice changes nothing. */
export async function importPastOrders(sql: HistorySql, key: string | undefined, payload: Row, fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init), now = new Date()) {
  if (!key) throw new HistoryInputError('WORKIZ_API_KEY is not set')
  const batch = word(payload.batch, 60), from = word(payload.from, 10), to = word(payload.to, 10), page = Number(payload.page ?? 1)
  if (!/^[a-z0-9-]+$/.test(batch)) throw new HistoryInputError('Batch is required')
  const day = /^\d{4}-\d{2}-\d{2}$/, span = Date.parse(to) - Date.parse(from)
  if (!day.test(from) || !day.test(to) || !(span >= 0 && span <= 365 * 86400000)) throw new HistoryInputError('Send from and to, at most a year apart')
  if (!Number.isInteger(page) || page < 1 || page > 100) throw new HistoryInputError('Page is wrong')
  const leaveOut = new Set((Array.isArray(payload.skip_clients) ? payload.skip_clients : []).map(value => word(value, 40)))
  const response = await fetcher(`https://api.workiz.com/crm/api/v2/jobs?pageSize=${historyPageSize}&page=${page}&field=created&order=ASC&dateProperty=date&dateOperator=between&date=${from}_${to}`,
    { redirect: 'manual', headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(25000) })
  if (!response.ok) throw new HistoryInputError(response.status === 429 ? 'Workiz asks to wait, try this page again in a minute' : `Workiz answered ${response.status}`, response.status === 429 ? 429 : 502)
  const result = await response.json() as { data?: Row[]; hasMore?: boolean }
  if (!Array.isArray(result?.data)) throw new HistoryInputError('Workiz gave an unexpected list', 502)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Indianapolis', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  await ensurePastOrders(sql)
  const skipped: { source_id: string; reason: string }[] = [], fresh: ReturnType<typeof pastOrderRow>[] = []
  const known = new Set((await sql.query("select source_id from crm_past_orders where source = 'workiz'") as { source_id: string }[]).map(row => row.source_id))
  for (const job of result.data) {
    const row = pastOrderRow(job)
    const reason = !row.source_id ? 'no number' : !row.service_date ? 'no date' : row.service_date >= today ? 'not past yet' : leaveOut.has(row.client_number) ? 'client left out' : known.has(row.source_id) ? 'already imported' : ''
    if (reason) { skipped.push({ source_id: row.source_id, reason }); continue }
    known.add(row.source_id)
    fresh.push(row)
  }
  const answer = { read: result.data.length, has_more: result.hasMore === true, would_add: fresh.length, skipped,
    unmatched: await withoutClient(sql, fresh) }
  if (payload.dry_run === true || !fresh.length) return { added: 0, ...answer }
  const rows = await sql.query(`insert into crm_past_orders (id, source, source_id, source_uuid, client_number, customer, phone, phone_digits, phone2_digits, email, address,
      service_date, service_window, name, job_type, status, description, notes, items, payments, tags, total, due, import_batch)
    select 'past:workiz:' || o.source_id, 'workiz', o.source_id, o.source_uuid, o.client_number, o.customer, o.phone, o.phone_digits, o.phone2_digits, o.email, o.address,
      o.service_date, o.service_window, o.name, o.job_type, o.status, o.description, o.notes, o.items, o.payments, o.tags, o.total, o.due, $1::text
    from jsonb_to_recordset($2::jsonb) as o(source_id text, source_uuid text, client_number text, customer text, phone text, phone_digits text, phone2_digits text, email text, address text,
      service_date date, service_window text, name text, job_type text, status text, description text, notes jsonb, items jsonb, payments jsonb, tags jsonb, total numeric, due numeric)
    on conflict do nothing returning id`, [batch, JSON.stringify(fresh)]) as { id: string }[]
  return { ...answer, added: rows.length }
}

/** Orders whose client has no card in the CRM: they would be kept but never seen, so the owner should hear about them. */
async function withoutClient(sql: HistorySql, rows: ReturnType<typeof pastOrderRow>[]) {
  if (!rows.length) return []
  const phones = new Set((await sql.query('select distinct phone from jobs') as { phone: string | null }[]).map(row => historyPhone(row.phone)).filter(Boolean))
  const numbers = new Set<string>()
  const [table] = await sql.query("select to_regclass('crm_clients')::text as name") as { name: string | null }[]
  if (table?.name) for (const row of await sql.query("select phone_digits, source_id from crm_clients where source = 'workiz'") as { phone_digits: string; source_id: string }[]) {
    if (row.phone_digits) phones.add(row.phone_digits)
    numbers.add(row.source_id)
  }
  return rows.filter(row => !phones.has(row.phone_digits) && !phones.has(row.phone2_digits) && !numbers.has(row.client_number)).map(row => row.source_id)
}

const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a.slice(0, 10)}T12:00:00Z`) - Date.parse(`${b.slice(0, 10)}T12:00:00Z`)) / 86400000
/** A visit that is also an order in the CRM is shown once, as that order: the same day, or up to three days apart when that order has no other pair. */
export function withoutCrmOrders<T extends { service_date: string; status: string }>(past: T[], orders: CrmOrder[]) {
  const used = new Set<string>(), hidden = new Set<T>()
  for (const item of past) {
    const sameDay = orders.filter(order => daysApart(order.service_date, item.service_date) === 0)
    if (!sameDay.length) continue
    used.add((sameDay.find(order => !used.has(order.id)) ?? sameDay[0]).id)
    hidden.add(item)
  }
  for (const item of past) {
    if (hidden.has(item)) continue
    const canceled = /^cancel/i.test(item.status)
    const near = orders.find(order => !used.has(order.id) && canceled === (order.status === 'canceled') && daysApart(order.service_date, item.service_date) <= 3)
    if (near) { used.add(near.id); hidden.add(item) }
  }
  return past.filter(item => !hidden.has(item))
}

/** History of one client: by phone, and by the Workiz client number for clients brought from Workiz. */
export async function findPastOrders(sql: HistorySql, payload: Row) {
  const phone = historyPhone(payload.phone), client = word(payload.client, 80), number = client.match(/^client:workiz:(.+)$/)?.[1] ?? ''
  if (!phone && !number) return []
  await ensurePastOrders(sql)
  const [table] = await sql.query("select to_regclass('crm_clients')::text as name") as { name: string | null }[]
  const numbers = new Set(number ? [number] : [])
  if (table?.name && phone) for (const row of await sql.query("select source_id from crm_clients where source = 'workiz' and phone_digits = $1::text", [phone]) as { source_id: string }[]) numbers.add(row.source_id)
  const past = await sql.query(`select id, source_id as number, client_number, customer, phone, address, service_date::text as service_date, service_window, name, job_type, status,
      description, notes, items, payments, tags, total, due, case when source_uuid <> '' then 'https://app.workiz.com/root/job/' || source_uuid || '/details' else '' end as link
    from crm_past_orders where ($1::text <> '' and $1::text in (phone_digits, phone2_digits)) or client_number in (select jsonb_array_elements_text($2::jsonb))
    order by service_date desc, source_id desc limit 200`, [phone, JSON.stringify([...numbers])]) as PastOrder[]
  if (!past.length) return []
  const phones = [...new Set([phone, ...past.map(item => historyPhone(item.phone))].filter(Boolean))]
  const orders = await sql.query(`select id, left(service_date::text, 10) as service_date, coalesce(status, '') as status from jobs
    where service_date is not null and right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10) in (select jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(phones)]) as CrmOrder[]
  return withoutCrmOrders(past, orders).map(item => ({ ...item, total: Number(item.total), due: Number(item.due) }))
}

export async function pastOrdersSummary(sql: HistorySql) {
  await ensurePastOrders(sql)
  return sql.query(`select import_batch as batch, count(*)::int as orders, count(distinct client_number)::int as clients, min(service_date)::text as first, max(service_date)::text as last
    from crm_past_orders group by import_batch order by import_batch`)
}

// The way back: removes exactly the orders of one import and nothing else.
export async function removePastOrders(sql: HistorySql, batch: string) {
  await ensurePastOrders(sql)
  return (await sql.query('delete from crm_past_orders where import_batch = $1 returning id', [batch]) as unknown[]).length
}

export class HistoryInputError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

// Owner only: the caller checks the session before this.
export async function pastOrdersRoute(sql: HistorySql, request: Request, pathname: string, key: string | undefined, fetcher?: typeof fetch): Promise<{ value: unknown; status: number }> {
  try {
    if (pathname === '/api/past-orders' && request.method === 'GET') return { value: await pastOrdersSummary(sql), status: 200 }
    // The phone travels in the body, not in the address, so it never lands in logs.
    if (pathname === '/api/past-orders/find' && request.method === 'POST') return { value: await findPastOrders(sql, await request.json() as Row), status: 200 }
    if (pathname === '/api/past-orders/import' && request.method === 'POST') return { value: await importPastOrders(sql, key, await request.json() as Row, fetcher), status: 200 }
    const undo = pathname.match(/^\/api\/past-orders\/import\/([a-z0-9-]+)$/)
    if (undo && request.method === 'DELETE') return { value: { removed: await removePastOrders(sql, undo[1]) }, status: 200 }
    return { value: { error: 'Not found' }, status: 404 }
  } catch (error) {
    if (error instanceof HistoryInputError) return { value: { error: error.message }, status: error.status }
    if (error instanceof SyntaxError) return { value: { error: 'The request could not be read' }, status: 400 }
    throw error
  }
}
