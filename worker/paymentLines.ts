import type { PaidLine, PaymentLines } from '../shared/linePayments'

// Which lines of Work and parts a payment was for. Own table: nothing here writes to `jobs` or `offline_payments`, so amounts, statistics,
// Nestwise, Stripe, invoices and the Workiz link never see it. It is only read back to mark the lines Paid or Refund.

type PaymentLinesSql = { query: (query: string, params?: unknown[]) => Promise<unknown> }
type PaymentLinesJob = { id: string; payments?: unknown; finance_items?: unknown }
export type PaymentLinesResult = { status: number; value: unknown }

let paymentLinesTable: Promise<unknown> | undefined
export async function ensurePaymentLines(sql: PaymentLinesSql) {
  paymentLinesTable ??= (async () => {
    await sql.query(`create table if not exists job_payment_lines (
      job_id text not null references jobs(id) on delete cascade, payment_id text not null, lines jsonb not null,
      updated_by text, updated_at timestamptz not null default now(), primary key (job_id, payment_id)
    )`)
  })()
  try { await paymentLinesTable } catch (error) { paymentLinesTable = undefined; throw error }
}

const paymentLinesProblem = (status: number, error: string): PaymentLinesResult => ({ status, value: { error } })
const paymentLinesList = (value: unknown) => (Array.isArray(value) ? value : []) as Record<string, unknown>[]

async function readPaymentLines(sql: PaymentLinesSql, jobId: string): Promise<PaymentLinesResult> {
  const rows = (await sql.query('select payment_id, lines from job_payment_lines where job_id = $1', [jobId])) as { payment_id: string; lines: PaidLine[] }[]
  // The CRM asks what happened when a payment is voided; only "I actually returned money to the customer" is a refund.
  const returned = (await sql.query("select id::text as id from offline_payments where job_id = $1 and status = 'voided' and void_disposition = 'returned'", [jobId])) as { id: string }[]
  const value: PaymentLines = { lines: Object.fromEntries(rows.map(row => [row.payment_id, row.lines])), returned: returned.map(row => row.id) }
  return { status: 200, value }
}

/** The caller has already checked the sign-in and the access to this order. */
export async function paymentLinesRoute(sql: PaymentLinesSql, request: Request, job: PaymentLinesJob, userId: string): Promise<PaymentLinesResult> {
  if (request.method !== 'GET' && request.method !== 'POST') return paymentLinesProblem(405, 'Method not allowed')
  await ensurePaymentLines(sql)
  if (request.method === 'GET') return readPaymentLines(sql, job.id)
  const body = (await request.json().catch(() => null)) as { payment?: unknown; lines?: unknown } | null
  const payment = paymentLinesList(job.payments).find(row => typeof body?.payment === 'string' && row.id === body.payment)
  if (!payment) return paymentLinesProblem(404, 'Payment not found')
  if (!Array.isArray(body?.lines) || body.lines.length > 200) return paymentLinesProblem(400, 'Choose what the payment was for')
  const work = paymentLinesList(job.finance_items), lines: PaidLine[] = []
  for (const line of paymentLinesList(body.lines)) {
    const item = work.find(row => row.id === line?.id), cents = line?.cents
    if (!item || lines.some(row => row.id === line.id)) return paymentLinesProblem(409, 'The work in this order changed. Open the order again.')
    if (typeof cents !== 'number' || !Number.isSafeInteger(cents) || cents <= 0 || cents > Math.round(Number(item.lineTotalCents))) return paymentLinesProblem(400, 'A line cannot get more than its price')
    lines.push({ id: String(item.id), label: String(item.label || ''), cents })
  }
  if (lines.reduce((sum, line) => sum + line.cents, 0) > Math.round(Number(payment.amount) * 100)) return paymentLinesProblem(400, 'The lines are more than the payment')
  if (lines.length) await sql.query(`insert into job_payment_lines (job_id, payment_id, lines, updated_by) values ($1, $2, $3::jsonb, $4)
    on conflict (job_id, payment_id) do update set lines = excluded.lines, updated_by = excluded.updated_by, updated_at = now()`, [job.id, String(payment.id), JSON.stringify(lines), userId])
  else await sql.query('delete from job_payment_lines where job_id = $1 and payment_id = $2', [job.id, String(payment.id)])
  return readPaymentLines(sql, job.id)
}
