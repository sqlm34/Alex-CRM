import {
  minimumOnlineCents,
  normalizeSignature,
  paymentAgreement,
  type InvoiceDates,
  type InvoicePaymentLink,
  type InvoiceSignature,
  type OnlinePayment,
  type PublicInvoice,
  type StaffInvoice,
} from '../shared/onlineInvoice'

// Online card payment for one invoice.
//
// The client opens a private link, signs and types the card into Stripe's own
// form. This module never sees card data. Every charge is a row in the existing
// stripe_payment_attempts ledger, so the same recorder, webhook and Nestwise
// outbox that serve Tap to Pay count the money exactly once.

export type OnlineInvoiceEnv = {
  ONLINE_INVOICE_PAYMENTS_ENABLED?: string
  ONLINE_INVOICE_PAGE_URL?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_PUBLISHABLE_KEY?: string
}

type Row = Record<string, unknown>
type Sql = {
  query: (text: string, values?: unknown[]) => Promise<unknown>
}

type LinkRow = {
  id: string
  job_id: string
  token: string
  invoice_number: string
  requested_cents: number | null
  created_by: string | null
  created_at: string | Date
  expires_at: string | Date
  emailed_at: string | Date | null
  first_viewed_at: string | Date | null
  paid_at: string | Date | null
  revoked_at: string | Date | null
}

export type OnlineAttempt = {
  id: string
  job_id: string
  created_by?: string | null
  stripe_payment_intent_id?: string | null
  internal_status: string
  charge_amount_cents: number
  card_brand?: string | null
  metadata?: Row | null
  completed_at?: string | Date | null
  updated_at: string | Date
}

export type OnlineIntent = { id: string; status?: string; client_secret?: string }

export type InvoiceFigures = {
  customer: string
  email: string
  service: string
  canceled: boolean
  items: { label: string; description: string; quantity: number; amountCents: number }[]
  totalCents: number
  paidCents: number
  balanceCents: number
}

/** What the Worker already does well stays in the Worker and is passed in. */
export type OnlineInvoiceDeps = {
  sql: Sql
  env: OnlineInvoiceEnv
  currency: string
  figures: (jobId: string) => Promise<InvoiceFigures>
  reserve: (input: {
    jobId: string
    amountCents: number
    currency: string
    idempotencyKey: string
    createdBy: string | null
    metadata: Record<string, string>
  }) => Promise<OnlineAttempt & { idempotency_key: string }>
  createIntent: (body: URLSearchParams, idempotencyKey: string) => Promise<OnlineIntent>
  retrieveIntent: (id: string) => Promise<OnlineIntent>
  /** Asks Stripe for the real status and records a succeeded payment once. */
  verify: (attempt: OnlineAttempt) => Promise<unknown>
  cancel: (attempt: OnlineAttempt) => Promise<unknown>
  markFailed: (attemptId: string, error: unknown) => Promise<unknown>
}

export class OnlineInvoiceError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const activeStatuses = ['reserved', 'requires_payment_method', 'requires_confirmation', 'requires_capture', 'processing']
const settledStatuses = ['recorded', 'succeeded', 'reconciliation_required']
const linkLifetimeDays = 30
const signatureLimitPerLink = 40
const busyMessage = 'Another payment for this invoice is already in progress. Please call (463) 248-8429.'
const unavailableMessage = 'Card payment is not available right now. Your card was not charged. Please call (463) 248-8429.'

const iso = (value: string | Date | null | undefined) => (value ? new Date(value).toISOString() : undefined)

export function onlineInvoicesEnabled(env: OnlineInvoiceEnv) {
  if (env.ONLINE_INVOICE_PAYMENTS_ENABLED !== 'true') return false
  const secret = env.STRIPE_SECRET_KEY?.match(/^(?:sk|rk)_(live|test)_/)?.[1]
  const publishable = env.STRIPE_PUBLISHABLE_KEY?.match(/^pk_(live|test)_/)?.[1]
  // A live card form with a test key (or the reverse) could never be paid.
  return Boolean(secret && secret === publishable)
}

export function invoicePageUrl(env: OnlineInvoiceEnv, token: string) {
  // The token sits after '#', so browsers never send it to a web server log.
  return `${env.ONLINE_INVOICE_PAGE_URL || 'https://aleksappliancerepair.com/pay/'}#${token}`
}

function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_')
}

async function rows<T>(sql: Sql, text: string, values: unknown[] = []) {
  return (await sql.query(text, values)) as T[]
}

async function invoiceVersion(link: LinkRow, invoice: InvoiceFigures, dueCents: number) {
  const source = JSON.stringify([link.id, invoice.items, invoice.totalCents, invoice.paidCents, dueCents])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  return [...new Uint8Array(digest)].slice(0, 12).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const linkAttempts = (sql: Sql, linkId: string) => rows<OnlineAttempt>(
  sql,
  `select * from stripe_payment_attempts
   where metadata->>'channel' = 'online_invoice' and metadata->>'link_id' = $1::text
   order by created_at, id`,
  [linkId],
)

const activeAttempts = (sql: Sql, jobId: string) => rows<OnlineAttempt>(
  sql,
  `select * from stripe_payment_attempts
   where job_id = $1::text and internal_status = any($2::text[])
   order by created_at, id`,
  [jobId, activeStatuses],
)

const isOnline = (attempt: OnlineAttempt) => attempt.metadata?.channel === 'online_invoice'

function paymentOf(attempt: OnlineAttempt): OnlinePayment {
  return {
    amountCents: Number(attempt.charge_amount_cents),
    paidAt: iso(attempt.completed_at || attempt.updated_at)!,
    cardBrand: attempt.card_brand || undefined,
  }
}

async function readInvoice(deps: OnlineInvoiceDeps, link: LinkRow) {
  const attempts = await linkAttempts(deps.sql, link.id)
  const invoice = await deps.figures(link.job_id)
  const settled = attempts.find((attempt) => settledStatuses.includes(attempt.internal_status))
  const requested = link.requested_cents == null ? null : Number(link.requested_cents)
  const dueCents = requested == null ? invoice.balanceCents : Math.min(requested, invoice.balanceCents)
  const status: PublicInvoice['status'] = settled ? 'paid'
    : link.revoked_at ? 'replaced'
      : invoice.canceled ? 'canceled'
        : new Date(link.expires_at).getTime() <= Date.now() ? 'expired'
          : dueCents < minimumOnlineCents ? 'nothing_due'
            : attempts.some((attempt) => attempt.internal_status === 'processing') ? 'processing'
              : 'payable'
  return { attempts, invoice, settled, dueCents, status }
}

export async function invoiceDates(sql: Sql, jobId: string): Promise<InvoiceDates | null> {
  const [row] = await rows<{ invoice_date: string; due_date: string }>(
    sql, 'select invoice_date::text, due_date::text from job_invoices where job_id = $1::text', [jobId])
  return row ? { invoiceDate: row.invoice_date, dueDate: row.due_date } : null
}

const validDay = (value: unknown) => typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)

async function saveInvoiceDates(deps: OnlineInvoiceDeps, jobId: string, userId: string, body: Row) {
  if (!validDay(body.invoiceDate) || !validDay(body.dueDate)) throw new OnlineInvoiceError('Choose valid invoice dates.', 400)
  if (String(body.dueDate) < String(body.invoiceDate)) throw new OnlineInvoiceError('The due date cannot be before the invoice date.', 400)
  await deps.sql.query(
    `insert into job_invoices (job_id, invoice_date, due_date, created_by) values ($1::text, $2::date, $3::date, $4::text)
     on conflict (job_id) do update set invoice_date = excluded.invoice_date, due_date = excluded.due_date, updated_at = now()`,
    [jobId, body.invoiceDate, body.dueDate, userId],
  )
}

async function publicInvoice(deps: OnlineInvoiceDeps, link: LinkRow): Promise<PublicInvoice> {
  const { invoice, settled, dueCents, status } = await readInvoice(deps, link)
  // A dead link tells its holder nothing about the order behind it.
  if (['replaced', 'expired', 'canceled'].includes(status)) return { status }
  const dates = await invoiceDates(deps.sql, link.job_id)
  const base: PublicInvoice = {
    status,
    invoiceNumber: link.invoice_number,
    ...dates,
    customer: invoice.customer,
    service: invoice.service,
    items: invoice.items,
    totalCents: invoice.totalCents,
    paidCents: invoice.paidCents,
    balanceCents: invoice.balanceCents,
  }
  if (settled) return { ...base, payment: paymentOf(settled) }
  if (status !== 'payable') return base
  return {
    ...base,
    dueCents,
    deposit: dueCents < invoice.balanceCents,
    version: await invoiceVersion(link, invoice, dueCents),
    agreement: paymentAgreement(dueCents, link.invoice_number),
    publishableKey: deps.env.STRIPE_PUBLISHABLE_KEY,
    currency: deps.currency,
  }
}

/** Brings one unfinished online attempt to its true end. Returns false while Stripe is still processing it. */
async function closeAttempt(deps: OnlineInvoiceDeps, attempt: OnlineAttempt) {
  if (attempt.stripe_payment_intent_id) {
    const intent = await deps.retrieveIntent(attempt.stripe_payment_intent_id)
    if (intent.status === 'processing') return false
    if (intent.status === 'succeeded' || intent.status === 'canceled') {
      await recordOrFlag(deps, attempt)
      return true
    }
  }
  try {
    await deps.cancel(attempt)
  } catch (error) {
    // The client can finish paying between the two calls; then the money wins.
    if (!attempt.stripe_payment_intent_id) throw error
    const intent = await deps.retrieveIntent(attempt.stripe_payment_intent_id)
    if (intent.status !== 'succeeded') throw error
    await recordOrFlag(deps, attempt)
  }
  return true
}

/** The recorder flags money it cannot fit into the order; that is a result, not a crash. */
async function recordOrFlag(deps: OnlineInvoiceDeps, attempt: OnlineAttempt) {
  try {
    await deps.verify(attempt)
  } catch (error) {
    const [current] = await rows<OnlineAttempt>(deps.sql, 'select * from stripe_payment_attempts where id = $1::uuid', [attempt.id])
    if (current?.internal_status !== 'reconciliation_required') throw error
  }
}

/** Lets staff take cash or Tap to Pay when a client left the payment page halfway. */
export async function releaseOnlineAttempts(deps: OnlineInvoiceDeps, jobId: string) {
  if (!onlineInvoicesEnabled(deps.env)) return
  for (const attempt of await activeAttempts(deps.sql, jobId)) {
    if (isOnline(attempt)) await closeAttempt(deps, attempt)
  }
}

async function findLink(sql: Sql, token: string) {
  if (!/^[A-Za-z0-9_-]{22,64}$/.test(token)) return undefined
  return (await rows<LinkRow>(sql, 'select * from invoice_payment_links where token = $1::text limit 1', [token]))[0]
}

async function startPayment(deps: OnlineInvoiceDeps, link: LinkRow, request: Request, body: Row) {
  const signerName = String(body.signerName || '').replace(/\s+/g, ' ').trim()
  if (signerName.length < 2 || signerName.length > 120) throw new OnlineInvoiceError('Please type your full name.', 400)
  const strokes = normalizeSignature(body.signature)
  if (!strokes) throw new OnlineInvoiceError('Please sign in the box.', 400)

  let view = await publicInvoice(deps, link)
  if (view.status !== 'payable') return { invoice: view }
  if (body.version !== view.version) return { changed: true, invoice: view }

  const [signed] = await rows<{ count: number }>(
    deps.sql, 'select count(*)::int as count from invoice_payment_signatures where link_id = $1::uuid', [link.id])
  if (Number(signed?.count || 0) >= signatureLimitPerLink) {
    throw new OnlineInvoiceError('Too many payment attempts for this invoice. Please call (463) 248-8429.', 429)
  }

  let ready: { attempt: OnlineAttempt; clientSecret: string } | undefined
  for (const attempt of await activeAttempts(deps.sql, link.job_id)) {
    if (!isOnline(attempt)) throw new OnlineInvoiceError(busyMessage, 409)
    const same = attempt.metadata?.link_id === link.id && Number(attempt.charge_amount_cents) === view.dueCents
    if (same && !attempt.stripe_payment_intent_id) continue
    if (same) {
      const intent = await deps.retrieveIntent(attempt.stripe_payment_intent_id!)
      if (intent.client_secret && ['requires_payment_method', 'requires_confirmation', 'requires_action'].includes(intent.status || '')) {
        ready = { attempt, clientSecret: intent.client_secret }
        continue
      }
    }
    if (!(await closeAttempt(deps, attempt))) throw new OnlineInvoiceError(busyMessage, 409)
  }

  if (!ready) {
    view = await publicInvoice(deps, link)
    if (view.status !== 'payable') return { invoice: view }
    if (body.version !== view.version) return { changed: true, invoice: view }
    ready = await openAttempt(deps, link, view.dueCents!)
  }

  await deps.sql.query(
    `insert into invoice_payment_signatures (
       id, link_id, job_id, attempt_id, signer_name, strokes, amount_cents, agreement, invoice_snapshot, ip_address, user_agent
     ) values ($1::uuid, $2::uuid, $3::text, $4::uuid, $5::text, $6::jsonb, $7::integer, $8::text, $9::jsonb, $10::text, $11::text)`,
    [
      crypto.randomUUID(), link.id, link.job_id, ready.attempt.id, signerName, JSON.stringify(strokes), view.dueCents,
      view.agreement,
      JSON.stringify({
        invoiceNumber: view.invoiceNumber, customer: view.customer, items: view.items,
        totalCents: view.totalCents, paidCents: view.paidCents, dueCents: view.dueCents, version: view.version,
      }),
      request.headers.get('CF-Connecting-IP')?.slice(0, 80) || null,
      request.headers.get('User-Agent')?.slice(0, 400) || null,
    ],
  )
  await deps.sql.query('update stripe_payment_attempts set updated_at = now() where id = $1::uuid', [ready.attempt.id])
  return { invoice: view, clientSecret: ready.clientSecret }
}

async function openAttempt(deps: OnlineInvoiceDeps, link: LinkRow, amountCents: number) {
  // Two taps, or two phones, share the key and therefore the same single charge.
  const closed = (await linkAttempts(deps.sql, link.id)).filter((attempt) => !activeStatuses.includes(attempt.internal_status)).length
  const attempt = await deps.reserve({
    jobId: link.job_id,
    amountCents,
    currency: deps.currency,
    idempotencyKey: `online:${link.id}:${closed}`,
    createdBy: link.created_by,
    metadata: { channel: 'online_invoice', link_id: link.id },
  })
  let intent: OnlineIntent
  try {
    if (attempt.stripe_payment_intent_id) {
      intent = await deps.retrieveIntent(attempt.stripe_payment_intent_id)
    } else {
      const { email } = await deps.figures(link.job_id)
      const body = new URLSearchParams({
        amount: String(amountCents),
        currency: deps.currency,
        capture_method: 'automatic',
        description: `Alex Appliance Repair invoice #${link.invoice_number}`,
        'allowed_payment_method_types[]': 'card',
        'metadata[job_id]': link.job_id,
        'metadata[payment_attempt_id]': attempt.id,
        'metadata[channel]': 'online_invoice',
      })
      // Stripe emails its own receipt after a successful live payment.
      if (email) body.set('receipt_email', email)
      intent = await deps.createIntent(body, attempt.idempotency_key)
    }
    if (!intent.client_secret) throw new Error('Stripe returned no client secret')
  } catch (error) {
    console.error('Online invoice payment could not start', error instanceof Error ? error.message : 'unknown error')
    if (!attempt.stripe_payment_intent_id) await deps.markFailed(attempt.id, error)
    throw new OnlineInvoiceError(unavailableMessage, 502)
  }
  const [tracked] = await rows<OnlineAttempt>(
    deps.sql,
    `update stripe_payment_attempts
     set stripe_payment_intent_id = $2::text, stripe_status = $3::text, updated_at = now(),
         internal_status = case when internal_status = 'reserved' then 'requires_payment_method' else internal_status end
     where id = $1::uuid and coalesce(stripe_payment_intent_id, $2::text) = $2::text and internal_status = any($4::text[])
     returning *`,
    [attempt.id, intent.id, intent.status || 'requires_payment_method', activeStatuses],
  )
  // Staff released this attempt meanwhile: never hand out a charge nobody tracks.
  if (!tracked) throw new OnlineInvoiceError(busyMessage, 409)
  return { attempt: tracked, clientSecret: intent.client_secret }
}

async function completePayment(deps: OnlineInvoiceDeps, link: LinkRow) {
  for (const attempt of await linkAttempts(deps.sql, link.id)) {
    if (activeStatuses.includes(attempt.internal_status) && attempt.stripe_payment_intent_id) await recordOrFlag(deps, attempt)
  }
  return { invoice: await publicInvoice(deps, link) }
}

async function readBody(request: Request): Promise<Row> {
  const text = await request.text()
  if (text.length > 80_000) throw new OnlineInvoiceError('Request is too large.', 413)
  try {
    const value = JSON.parse(text || '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch { /* answered below */ }
  throw new OnlineInvoiceError('Request is not valid.', 400)
}

/** Public routes: the secret token in the path is the only credential. */
export async function publicInvoiceRoute(request: Request, deps: OnlineInvoiceDeps, token: string, action: string) {
  if (!onlineInvoicesEnabled(deps.env)) throw new OnlineInvoiceError('Online payment is not available.', 503)
  const link = await findLink(deps.sql, token)
  if (!link) throw new OnlineInvoiceError('This invoice link was not found.', 404)
  if (!action && request.method === 'GET') {
    if (!link.first_viewed_at) {
      await deps.sql.query('update invoice_payment_links set first_viewed_at = now() where id = $1::uuid and first_viewed_at is null', [link.id])
    }
    return { invoice: await publicInvoice(deps, link) }
  }
  if (action === 'pay' && request.method === 'POST') return startPayment(deps, link, request, await readBody(request))
  if (action === 'complete' && request.method === 'POST') return completePayment(deps, link)
  throw new OnlineInvoiceError('Not found', 404)
}

// ---- Staff side ----

export async function latestInvoiceSignature(sql: Sql, jobId: string, linkId?: string): Promise<InvoiceSignature | undefined> {
  const [row] = await rows<Row>(
    sql,
    `select s.signer_name, s.signed_at, s.amount_cents, s.strokes
     from invoice_payment_signatures s join stripe_payment_attempts a on a.id = s.attempt_id
     where s.job_id = $1::text and ($2::text is null or s.link_id::text = $2::text) and a.internal_status = any($3::text[])
     order by s.signed_at desc limit 1`,
    [jobId, linkId || null, settledStatuses],
  )
  const strokes = normalizeSignature(row?.strokes)
  if (!row || !strokes) return undefined
  return {
    signerName: String(row.signer_name),
    signedAt: iso(row.signed_at as string)!,
    amountCents: Number(row.amount_cents),
    strokes,
  }
}

async function staffLink(deps: OnlineInvoiceDeps, link: LinkRow): Promise<InvoicePaymentLink> {
  const { settled, dueCents, status } = await readInvoice(deps, link)
  return {
    id: link.id,
    url: invoicePageUrl(deps.env, link.token),
    invoiceNumber: link.invoice_number,
    requestedCents: link.requested_cents == null ? null : Number(link.requested_cents),
    dueCents,
    status,
    createdAt: iso(link.created_at)!,
    expiresAt: iso(link.expires_at)!,
    emailedAt: iso(link.emailed_at),
    viewedAt: iso(link.first_viewed_at),
    payment: settled ? paymentOf(settled) : undefined,
    paymentIntentId: settled?.stripe_payment_intent_id || undefined,
    needsReview: settled?.internal_status === 'reconciliation_required' || undefined,
    signature: settled ? await latestInvoiceSignature(deps.sql, link.job_id, link.id) : undefined,
  }
}

const currentLink = async (sql: Sql, jobId: string) => (await rows<LinkRow>(
  sql,
  `select * from invoice_payment_links where job_id = $1::text and revoked_at is null order by created_at desc limit 1`,
  [jobId],
))[0]

async function createLink(
  deps: OnlineInvoiceDeps,
  job: { id: string; invoiceNumber: string },
  userId: string,
  value: unknown,
) {
  const requested = value == null ? null : Number(value)
  if (requested != null && (!Number.isSafeInteger(requested) || requested < minimumOnlineCents)) {
    throw new OnlineInvoiceError('Enter $0.50 or more.', 400)
  }
  const existing = await currentLink(deps.sql, job.id)
  if (existing && !existing.paid_at) {
    const existingRequest = existing.requested_cents == null ? null : Number(existing.requested_cents)
    const { status } = await readInvoice(deps, existing)
    if (existingRequest === requested && ['payable', 'processing'].includes(status)) return
  }
  // The old page must be unable to charge before a new link exists.
  await releaseOnlineAttempts(deps, job.id)
  if ((await activeAttempts(deps.sql, job.id)).length) throw new OnlineInvoiceError('A card payment for this order is in progress. Try again in a minute.', 409)
  const invoice = await deps.figures(job.id)
  if (invoice.canceled) throw new OnlineInvoiceError('This order is canceled.', 409)
  if (invoice.balanceCents < minimumOnlineCents) throw new OnlineInvoiceError('This order has no balance to pay.', 409)
  if (requested != null && requested > invoice.balanceCents) throw new OnlineInvoiceError('Payment amount cannot exceed balance.', 409)
  await deps.sql.query(
    'update invoice_payment_links set revoked_at = now() where job_id = $1::text and revoked_at is null and paid_at is null', [job.id])
  const [created] = await rows<LinkRow>(
    deps.sql,
    `insert into invoice_payment_links (id, job_id, token, invoice_number, requested_cents, created_by, expires_at)
     values ($1::uuid, $2::text, $3::text, $4::text, $5::integer, $6::text, now() + make_interval(days => $7::integer))
     on conflict (job_id) where revoked_at is null and paid_at is null do nothing
     returning *`,
    [crypto.randomUUID(), job.id, createToken(), job.invoiceNumber, requested, userId, linkLifetimeDays],
  )
  if (!created) throw new OnlineInvoiceError('Another payment link was created just now. Please try again.', 409)
}

export type StaffContext = {
  job: { id: string; invoiceNumber: string }
  userId: string
  sendEmail: (online: { url: string; dueCents: number; deposit: boolean }, invoiceNumber: string) => Promise<string>
}

/** Staff routes: the caller has already checked the session and access to the job. */
export async function staffInvoiceRoute(
  request: Request, deps: OnlineInvoiceDeps, action: string, context: StaffContext,
): Promise<StaffInvoice & { email?: string }> {
  const { job, userId } = context
  if (!onlineInvoicesEnabled(deps.env)) {
    if (request.method === 'GET') return { enabled: false, dates: null, link: null }
    throw new OnlineInvoiceError('Online payment is not switched on yet.', 503)
  }
  let email: string | undefined
  if (!action && request.method === 'PATCH') {
    await saveInvoiceDates(deps, job.id, userId, await readBody(request))
  } else if (!action && request.method === 'POST') {
    await createLink(deps, job, userId, (await readBody(request)).amountCents)
  } else if (!action && request.method === 'DELETE') {
    await turnOffLink(deps, job.id)
  } else if (action === 'email' && request.method === 'POST') {
    email = await emailLink(deps, context)
  } else if (action || request.method !== 'GET') {
    throw new OnlineInvoiceError('Not found', 404)
  }
  const link = await currentLink(deps.sql, job.id)
  return { enabled: true, dates: await invoiceDates(deps.sql, job.id), link: link ? await staffLink(deps, link) : null, email }
}

async function turnOffLink(deps: OnlineInvoiceDeps, jobId: string) {
  await releaseOnlineAttempts(deps, jobId)
  if ((await activeAttempts(deps.sql, jobId)).some(isOnline)) {
    throw new OnlineInvoiceError('The client is paying right now. Try again in a minute.', 409)
  }
  const link = await currentLink(deps.sql, jobId)
  if (link && (await readInvoice(deps, link)).settled) {
    throw new OnlineInvoiceError('The client has already paid through this link.', 409)
  }
  await deps.sql.query(
    'update invoice_payment_links set revoked_at = now() where job_id = $1::text and revoked_at is null and paid_at is null', [jobId])
}

async function emailLink(deps: OnlineInvoiceDeps, context: StaffContext) {
  const link = await currentLink(deps.sql, context.job.id)
  if (!link) throw new OnlineInvoiceError('Create a payment link first.', 409)
  const { invoice, dueCents, status } = await readInvoice(deps, link)
  if (status !== 'payable') throw new OnlineInvoiceError('This payment link can no longer be paid.', 409)
  const email = await context.sendEmail(
    { url: invoicePageUrl(deps.env, link.token), dueCents, deposit: dueCents < invoice.balanceCents }, link.invoice_number)
  await deps.sql.query('update invoice_payment_links set emailed_at = now() where id = $1::uuid', [link.id])
  return email
}

// ---- Background work, called after every payment request and by the cron ----

export type OnlinePaymentNotice = {
  jobId: string
  invoiceNumber: string
  amountCents: number
  needsReview: boolean
}

export async function finishOnlinePayments(deps: OnlineInvoiceDeps, notify: (notice: OnlinePaymentNotice) => Promise<unknown>) {
  if (!onlineInvoicesEnabled(deps.env)) return
  const stale = await rows<OnlineAttempt>(
    deps.sql,
    `select * from stripe_payment_attempts
     where metadata->>'channel' = 'online_invoice' and internal_status = any($1::text[]) and updated_at < now() - interval '20 minutes'
     order by updated_at limit 10`,
    [activeStatuses],
  )
  for (const attempt of stale) {
    try {
      await closeAttempt(deps, attempt)
    } catch {
      console.error('Online invoice attempt could not be closed', attempt.id)
    }
  }

  // Claim first, then notify: two overlapping runs never announce one payment twice.
  const claimed = await rows<OnlineAttempt>(
    deps.sql,
    `update stripe_payment_attempts
     set metadata = metadata || jsonb_build_object('notified_at', now()::text)
     where id in (
       select id from stripe_payment_attempts
       where metadata->>'channel' = 'online_invoice' and internal_status in ('recorded', 'reconciliation_required')
         and not metadata ? 'notified_at'
       order by updated_at limit 10 for update skip locked
     ) and not metadata ? 'notified_at'
     returning *`,
  )
  for (const attempt of claimed) {
    const [link] = await rows<LinkRow>(
      deps.sql,
      'update invoice_payment_links set paid_at = coalesce(paid_at, $2::timestamptz) where id = $1::uuid returning *',
      [attempt.metadata?.link_id, iso(attempt.completed_at || attempt.updated_at)],
    )
    await notify({
      jobId: attempt.job_id,
      invoiceNumber: link?.invoice_number || '',
      amountCents: Number(attempt.charge_amount_cents),
      needsReview: attempt.internal_status === 'reconciliation_required',
    }).catch(() => console.error('Online invoice payment notice failed', attempt.id))
  }
}
