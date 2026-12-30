import { approvalAgreement, paymentPlan, readSignature, type ApprovalContent, type ApprovalItem, type DeclinedQuote, type JobApprovals, type PublicApproval, type StaffApproval } from '../shared/clientApproval'

// The client signs that they agree with the diagnosis, the repair and the price, before paying.
// The technician sends a private link from their own phone; the client opens it, reads and signs. Nothing here writes to `jobs`,
// messages anyone or moves money; the payment plan only says what the client agreed to pay and when. A signed row is never changed: a new price needs a new signature, and the old one stays.

type Row = Record<string, unknown>
type ApprovalSql = { query: (query: string, params?: unknown[]) => Promise<unknown> }
type ApprovalJob = { id: string; customer: string; phone: string; appliance: string; status: string; finance_items?: unknown }
type ApprovalRow = {
  id: string; job_id: string; token: string; diagnosis: string; order_number: string; first_items: unknown; prepared_at: string | Date; expires_at: string | Date
  signed_at: string | Date | null; signer_name: string | null; strokes: unknown; content: ApprovalContent | null; client_phone: string
  declined_at: string | Date | null; quote: Row[] | null; quote_items: ApprovalItem[] | null; quote_cents: number | null
}
/** What the Worker already knows how to do is passed in. */
export type ApprovalDeps = {
  sql: ApprovalSql
  pageUrl?: string
  work: (job: ApprovalJob) => { items: ApprovalItem[]; lines: { id: string; cents: number }[]; totalCents: number; paidCents: number }
}
export type ApprovalResult = { status: number; value: unknown; signed?: { jobId: string; signerName: string; totalCents: number } }

const approvalDays = 30
const approvalTokenLetters = 'abcdefghjkmnpqrstuvwxyz23456789'
const approvalProblem = (status: number, error: string): ApprovalResult => ({ status, value: { error } })
const approvalRows = async <T>(sql: ApprovalSql, text: string, values: unknown[] = []) => (await sql.query(text, values)) as T[]
const approvalTime = (value: string | Date) => new Date(value).toISOString()

let approvalTable: Promise<unknown> | undefined
export async function ensureApprovals(sql: ApprovalSql) {
  approvalTable ??= (async () => {
    await sql.query(`create table if not exists job_approvals (
      id uuid primary key, job_id text not null references jobs(id) on delete cascade, token text not null unique,
      diagnosis text not null default '', first_items jsonb not null default '[]', order_number text not null default '', client_phone text not null default '', prepared_by text,
      created_at timestamptz not null default now(), prepared_at timestamptz not null default now(), expires_at timestamptz not null default now(),
      declined_at timestamptz, quote jsonb, quote_items jsonb, quote_cents bigint,
      signed_at timestamptz, signer_name text, strokes jsonb, content jsonb, ip_address text, user_agent text,
      check (signed_at is null or (signer_name is not null and strokes is not null and content is not null and declined_at is null))
    )`)
    // One open request per order; signed and declined ones are kept beside it.
    await sql.query('create unique index if not exists job_approvals_open_idx on job_approvals (job_id) where signed_at is null and declined_at is null')
    await sql.query('create index if not exists job_approvals_job_idx on job_approvals (job_id, signed_at desc)')
  })()
  try { await approvalTable } catch (error) { approvalTable = undefined; throw error }
}

/** Letters and digits only: phones cut a link before a dash or a dot at its end. About 118 random bits. */
function approvalToken() {
  let token = ''
  while (token.length < 24) for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
    if (byte < 248 && token.length < 24) token += approvalTokenLetters[byte % 31]
  }
  return token
}

function approvalContent(deps: ApprovalDeps, row: ApprovalRow, job: ApprovalJob): ApprovalContent {
  const { items, lines, totalCents, paidCents } = deps.work(job)
  const plan = paymentPlan(lines, approvalFirst(row.first_items), totalCents, paidCents)
  return { orderNumber: row.order_number, customer: job.customer, appliance: job.appliance, diagnosis: row.diagnosis, items, totalCents, ...plan, agreement: approvalAgreement(totalCents, plan) }
}

const approvalFirst = (value: unknown) => (Array.isArray(value) ? value : []).filter((id): id is string => typeof id === 'string' && id.length <= 80).slice(0, 200)

async function approvalVersion(content: ApprovalContent) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(content)))
  return [...new Uint8Array(digest)].slice(0, 12).map(byte => byte.toString(16).padStart(2, '0')).join('')
}

async function approvalBody(request: Request): Promise<Row | null> {
  const text = await request.text()
  if (text.length > 80_000) return null
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch { return null }
}

// ---- The CRM side: the caller has already checked the sign-in and the access to this order ----

function staffApproval(deps: ApprovalDeps, row: ApprovalRow): StaffApproval {
  const strokes = readSignature(row.strokes)
  return {
    id: row.id, url: `${deps.pageUrl || 'https://aleksappliancerepair.com/sign/'}#${row.token}`, diagnosis: row.diagnosis, first: approvalFirst(row.first_items), preparedAt: approvalTime(row.prepared_at),
    status: row.signed_at ? 'signed' : new Date(row.expires_at).getTime() <= Date.now() ? 'expired' : 'waiting',
    ...(row.signed_at && row.content ? { signed: { ...row.content, signerName: row.signer_name || '', signedAt: approvalTime(row.signed_at), strokes: strokes || [], phone: row.client_phone } } : {}),
  }
}

/** Compares the values, because the database keeps the keys of an object in its own order. */
const approvalWork = ({ items, totalCents }: { items: ApprovalItem[]; totalCents: number }) =>
  JSON.stringify([totalCents, items.map(item => [item.label, item.quantity, item.amountCents])])

export async function jobApprovals(deps: ApprovalDeps, job: ApprovalJob): Promise<JobApprovals> {
  const all = await approvalRows<ApprovalRow>(deps.sql, 'select * from job_approvals where job_id = $1 order by signed_at desc nulls first', [job.id])
  const open = all.find(row => !row.signed_at && !row.declined_at), signed = all.filter(row => row.signed_at)
  const declined = all.filter(row => row.declined_at).sort((a, b) => approvalTime(b.declined_at!).localeCompare(approvalTime(a.declined_at!)))
  return {
    open: open ? staffApproval(deps, open) : null, signed: signed.map(row => staffApproval(deps, row)),
    declined: declined.map((row): DeclinedQuote => ({ id: row.id, declinedAt: approvalTime(row.declined_at!), totalCents: Number(row.quote_cents), items: row.quote_items || [], quote: row.quote || [] })),
    current: Boolean(signed[0]?.content && approvalWork(signed[0].content) === approvalWork(deps.work(job))),
  }
}

/** Keeps the refused quote before the CRM changes the order to the service call alone. Pressed twice, it keeps one copy. */
async function declineApproval(deps: ApprovalDeps, job: ApprovalJob, userId: string): Promise<ApprovalResult> {
  const { items, totalCents, paidCents } = deps.work(job)
  if (paidCents > 0) return approvalProblem(409, 'This order already has a payment. Change the work and the money by hand.')
  if (!(totalCents > 0)) return approvalProblem(409, 'There is no quote in this order.')
  const quote = JSON.stringify(Array.isArray(job.finance_items) ? job.finance_items : [])
  const values = [job.id, quote, JSON.stringify(items), totalCents, userId]
  const kept = await approvalRows<{ id: string }>(deps.sql, 'update job_approvals set declined_at = now() where job_id = $1::text and declined_at is not null and quote = $2::jsonb returning id', values.slice(0, 2))
  // An unsigned link stops working: the client's page then says there is nothing to sign.
  const open = await approvalRows<{ id: string }>(deps.sql, kept.length ? 'delete from job_approvals where job_id = $1::text and signed_at is null and declined_at is null returning id'
    : `update job_approvals set declined_at = now(), quote = $2::jsonb, quote_items = $3::jsonb, quote_cents = $4::bigint, prepared_by = $5::text
       where job_id = $1::text and signed_at is null and declined_at is null returning id`, kept.length ? [job.id] : values)
  if (!kept.length && !open.length) await deps.sql.query(
    `insert into job_approvals (id, job_id, token, declined_at, quote, quote_items, quote_cents, prepared_by)
     values ($6::uuid, $1::text, $7::text, now(), $2::jsonb, $3::jsonb, $4::bigint, $5::text)`, [...values, crypto.randomUUID(), approvalToken()])
  return { status: 200, value: await jobApprovals(deps, job) }
}

/** `decline` is the address /api/jobs/<id>/approval/decline. */
export async function staffApprovalRoute(deps: ApprovalDeps, request: Request, job: ApprovalJob, userId: string, orderNumber: () => Promise<string>, decline = false): Promise<ApprovalResult> {
  await ensureApprovals(deps.sql)
  if (decline) return request.method === 'POST' ? declineApproval(deps, job, userId) : approvalProblem(405, 'Method not allowed')
  if (request.method === 'GET') return { status: 200, value: await jobApprovals(deps, job) }
  if (request.method !== 'POST') return approvalProblem(405, 'Method not allowed')
  const body = await approvalBody(request)
  const diagnosis = typeof body?.diagnosis === 'string' ? body.diagnosis.replace(/\r\n?/g, '\n').trim() : ''
  if (diagnosis.length < 3) return approvalProblem(400, 'Write what you found, so the client knows what they agree with.')
  if (diagnosis.length > 2000) return approvalProblem(400, 'The diagnosis is too long. Keep it under 2,000 characters.')
  if (job.status === 'canceled') return approvalProblem(409, 'This order is canceled.')
  if (!(deps.work(job).totalCents > 0)) return approvalProblem(409, 'Add the repair and its price in Work and parts first.')
  // The same link stays valid until it is signed: the client's page always shows the newest diagnosis and price.
  await deps.sql.query(
    `insert into job_approvals (id, job_id, token, diagnosis, order_number, client_phone, prepared_by, expires_at, first_items)
     values ($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, now() + make_interval(days => $8::integer), $9::jsonb)
     on conflict (job_id) where signed_at is null and declined_at is null do update set diagnosis = excluded.diagnosis, first_items = excluded.first_items, order_number = excluded.order_number,
       client_phone = excluded.client_phone, prepared_by = excluded.prepared_by, prepared_at = now(), expires_at = excluded.expires_at`,
    [crypto.randomUUID(), job.id, approvalToken(), diagnosis, await orderNumber(), String(job.phone || '').slice(0, 40), userId, approvalDays, JSON.stringify(approvalFirst(body?.first))])
  return { status: 200, value: await jobApprovals(deps, job) }
}

// ---- The client's side: the secret in the address is the only key ----

const approvalJob = async (sql: ApprovalSql, id: string) => (await approvalRows<ApprovalJob>(sql, 'select * from jobs where id = $1 limit 1', [id]))[0]

async function publicApproval(deps: ApprovalDeps, row: ApprovalRow): Promise<PublicApproval> {
  const job = await approvalJob(deps.sql, row.job_id)
  if (row.signed_at && row.content) {
    const paidNowCents = job ? deps.work(job).paidCents : 0
    return { ...row.content, status: 'signed', signerName: row.signer_name || '', signedAt: approvalTime(row.signed_at), strokes: readSignature(row.strokes) || [], paidNowCents }
  }
  if (row.declined_at || !job || job.status === 'canceled') return { status: 'closed' }
  if (new Date(row.expires_at).getTime() <= Date.now()) return { status: 'expired' }
  const content = approvalContent(deps, row, job)
  if (!(content.totalCents > 0)) return { status: 'closed' }
  return { ...content, status: 'waiting', version: await approvalVersion(content) }
}

/** GET /api/public/approval/<secret> shows it, POST /api/public/approval/<secret>/sign signs it. */
export async function publicApprovalRoute(deps: ApprovalDeps, request: Request, path: string): Promise<ApprovalResult> {
  const match = path.match(/^\/api\/public\/approval\/([a-z0-9]{24})(\/sign)?$/)
  if (!match || request.method !== (match[2] ? 'POST' : 'GET')) return approvalProblem(404, 'Not found')
  await ensureApprovals(deps.sql)
  const find = async () => (await approvalRows<ApprovalRow>(deps.sql, 'select * from job_approvals where token = $1 limit 1', [match[1]]))[0]
  const row = await find()
  if (!row) return approvalProblem(404, 'Not found')
  const shown = await publicApproval(deps, row)
  if (!match[2] || shown.status !== 'waiting') return { status: 200, value: { approval: shown } }

  const body = await approvalBody(request)
  const signerName = typeof body?.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : ''
  if (signerName.length < 2 || signerName.length > 120) return approvalProblem(400, 'Please type your full name.')
  const strokes = readSignature(body?.signature)
  if (!strokes) return approvalProblem(400, 'Please sign in the box.')
  if (body?.version !== shown.version) return { status: 200, value: { approval: shown, changed: true } }

  const { orderNumber, customer, appliance, diagnosis, items, totalCents, paidCents, todayCents, laterCents, agreement } = shown as ApprovalContent
  const content: ApprovalContent = { orderNumber, customer, appliance, diagnosis, items, totalCents, paidCents, todayCents, laterCents, agreement }
  const saved = await approvalRows<ApprovalRow>(deps.sql,
    `update job_approvals set signed_at = now(), signer_name = $2::text, strokes = $3::jsonb, content = $4::jsonb, ip_address = $5::text, user_agent = $6::text
     where id = $1::uuid and signed_at is null and declined_at is null and diagnosis = $7::text returning *`,
    [row.id, signerName, JSON.stringify(strokes), JSON.stringify(content), request.headers.get('CF-Connecting-IP')?.slice(0, 80) || null,
      request.headers.get('User-Agent')?.slice(0, 400) || null, diagnosis])
  if (saved[0]) return { status: 200, value: { approval: await publicApproval(deps, saved[0]) }, signed: { jobId: row.job_id, signerName, totalCents } }
  // Signed a moment ago on another phone, or the diagnosis was edited in between: show what is true now.
  const now = await publicApproval(deps, (await find()) || row)
  return { status: 200, value: { approval: now, changed: now.status === 'waiting' } }
}
