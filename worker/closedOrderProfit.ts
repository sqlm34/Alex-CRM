import type { neon } from '@neondatabase/serverless'

// Reporting only: never updates the order, settlement ledger, or delivery queue.
// Latest recorded transition to Done wins; a reopened order is not yet closed. Test orders (shared/testOrders.ts) are left out.
export const CLOSED_ORDER_PROFIT_SQL = `
  with bounds as (
    select ($1 || '-01')::date start_date,
           (($1 || '-01')::date + interval '1 month')::date end_date
  ), done as (
    select c.job_id, (max(c.created_at) at time zone 'America/Indiana/Indianapolis')::date done_on
    from nestwise_integration.changes c cross join bounds b
    where c.source_kind = 'job' and c.after_data->>'status' = 'complete'
      and c.before_data->>'status' is distinct from 'complete'
      and c.created_at >= (b.start_date::timestamp at time zone 'America/Indiana/Indianapolis')
    group by c.job_id
  )
  select j.id, j.customer, to_char(d.done_on, 'YYYY-MM-DD') done_on,
    crm_stat_invoice(j.finance_items, j.invoice) as invoice_cents,
    coalesce(p.received, 0) received_cents, coalesce(cost.parts, 0) parts_cents,
    not crm_stat_diagnostic_only(j.finance_items) and coalesce(cost.entries, 0) = 0 as no_recorded_parts
  from done d cross join bounds b
  join jobs j on j.id = d.job_id and j.status = 'complete' and right(regexp_replace(coalesce(j.phone,''),'[^0-9]','','g'),10)<>'4632488429'
  left join lateral (
    select sum(crm_stat_cents(crm_stat_number(payment->>'amount') * 100)) received
    from jsonb_array_elements(case when jsonb_typeof(j.payments) = 'array' then j.payments else '[]'::jsonb end) payment
    where coalesce(payment->>'voidedAt', '') = ''
      and lower(coalesce(payment->>'status', '')) in ('', 'succeeded', 'completed', 'paid')
  ) p on true
  left join lateral (
    select sum(crm_stat_number(coalesce(r.data->>'expenseCents', r.data->>'totalCents'))) parts, count(*) entries
    from parts_receipts r
    where r.job_id = j.id and r.status = 'confirmed' and r.deleted_at is null
  ) cost on true
  where d.done_on < b.end_date and d.done_on <= (now() at time zone 'America/Indiana/Indianapolis')::date
  order by d.done_on, j.id
`

type Row = {
  id: string; customer: string; done_on: string; invoice_cents: number | string;
  received_cents: number | string; parts_cents: number | string; no_recorded_parts: boolean
}

export async function readClosedOrderProfit(sql: ReturnType<typeof neon>, month: string) {
  const rows = await sql.query(CLOSED_ORDER_PROFIT_SQL, [month]) as Row[]
  const orders = rows.map(row => {
    const invoiceCents = Number(row.invoice_cents)
    const receivedCents = Number(row.received_cents)
    const partsCents = Number(row.parts_cents)
    return { id: row.id, customer: row.customer, doneOn: row.done_on, invoiceCents, receivedCents, partsCents,
      profitCents: receivedCents - partsCents, noRecordedParts: row.no_recorded_parts }
  })
  const totals = orders.reduce((t, row) => ({
    invoiceCents: t.invoiceCents + row.invoiceCents, receivedCents: t.receivedCents + row.receivedCents,
    partsCents: t.partsCents + row.partsCents, profitCents: t.profitCents + row.profitCents
  }), { invoiceCents: 0, receivedCents: 0, partsCents: 0, profitCents: 0 })
  return { month, orders, totals }
}
