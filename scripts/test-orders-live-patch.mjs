// Test orders out of the statistics (worker/statisticsStorage.ts and worker/closedOrderProfit.ts on this branch), put into the exact live Worker bundle of Jan 2, 2027 (e8f43fbe).
// node scripts/test-orders-live-patch.mjs <live-worker.js> <output.js>, or --print for the lines to change. Every edit replaces one line with one line, inside the two sections.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const not = phone => ` and not crm_stat_test_order(${phone})`
const swap = (line, from, to) => { if (line.split(from).length !== 2) throw Error(from); return [line, line.replace(from, () => to)] }
const add = (line, text) => [line, line + text]
const made = "crm_stat_created_date(j.created_at)", madeOwn = 'crm_stat_created_date(created_at)'
export const edits = [
  ["    exception when invalid_datetime_format or datetime_field_overflow then return null;end $$`,",
    "    exception when invalid_datetime_format or datetime_field_overflow then return null;end $$`, `create or replace function crm_stat_test_order(phone text) returns boolean language sql immutable as $$ select right(regexp_replace(coalesce(phone,''),'[^0-9]','','g'),10)='4632488429' $$`,"],
  add(`        from jobs j where ${made}>=target and ${made}<(target+interval '1 month') and j.status<>'canceled'`, not('j.phone')),
  swap("    if TG_OP='UPDATE' and row(OLD.created_at,OLD.status,OLD.invoice,OLD.finance_items,OLD.payments,OLD.booking_source,OLD.booking_source_detail)", 'OLD.created_at,', 'OLD.created_at,OLD.phone,'),
  swap('      is not distinct from row(NEW.created_at,NEW.status,NEW.invoice,NEW.finance_items,NEW.payments,NEW.booking_source,NEW.booking_source_detail) then return NEW; end if;', 'NEW.created_at,', 'NEW.created_at,NEW.phone,'),
  swap("  `delete from crm_monthly_statistics where month>crm_stat_created_date(now()) and crm_stat_number(report->>'orders')=0 and crm_stat_number(report->>'received')=0 and crm_stat_number(report->>'receivedParts')=0`, `insert into crm_statistics_schema(version) values(7) on conflict do nothing`, `delete from crm_statistics_schema where version=6`",
    'values(7) on conflict do nothing`, `delete from crm_statistics_schema where version=6`', 'values(8) on conflict do nothing`, `delete from crm_statistics_schema where version<8`'),
  swap('      const version3 = await sql.query("select version from crm_statistics_schema where version=7 and not exists(select 1 from crm_statistics_schema where version=6)");',
    'version=7 and not exists(select 1 from crm_statistics_schema where version=6)', 'version=8 and not exists(select 1 from crm_statistics_schema where version<8)'),
  swap('    from jobs where created_at is not null group by 1 order by 1 desc`);', 'not null group', `not null${not('phone')} group`),
  add('    from receptionist_calls c where ended_at is not null', ' and not exists(select 1 from jobs t where t.id=c.job_id and crm_stat_test_order(t.phone))'),
  add("    count(*)::int as orders from jobs where created_at is not null and status<>'canceled'", not('phone')),
  add("    and j.status <> 'canceled'", not('j.phone')),
  add(`    from jobs where ${madeOwn} >= $1::date and ${madeOwn} < ($1::date + interval '1 month')`, not('phone')),
]
/** Profit on finished orders. In the live bundle this query is one line inside the route, so this is an insertion and not a whole line. */
export const profit = ["join jobs j on j.id = d.job_id and j.status = 'complete'", " and right(regexp_replace(coalesce(j.phone,''),'[^0-9]','','g'),10)<>'4632488429'"]

export function applyPatch(live) {
  if (live.includes('crm_stat_test_order')) throw Error('already in the live bundle')
  for (const [from] of edits) if (live.split(`\n${from}\n`).length !== 2) throw Error(`not a line found exactly once in the live bundle (${live.split(`\n${from}\n`).length - 1}): ${from.trim().slice(0, 90)}`)
  if (live.split(profit[0]).length !== 2) throw Error('the query of the profit is not there exactly once')
  const out = edits.reduce((text, [from, to]) => text.replace(`\n${from}\n`, () => `\n${to}\n`), live).replace(profit[0], () => profit.join(''))
  if (edits.reduce((text, [from, to]) => text.replace(`\n${to}\n`, () => `\n${from}\n`), out.replace(profit.join(''), () => profit[0])) !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') console.log(JSON.stringify({ edits, profit }))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyPatch(live)
    writeFileSync(process.argv[3], out)
    console.log('ok, test orders out of the statistics', edits.length, live.length, out.length)
  }
}
