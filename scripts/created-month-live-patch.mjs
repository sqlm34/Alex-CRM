// Statistics by the day the order was created (worker/statisticsStorage.ts on this branch), put into the exact live Worker bundle, which has code that is in no branch.
// node scripts/created-month-live-patch.mjs <live-worker.js> <output.js>, or --print for the lines to change. Every edit replaces one line with one line.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const indy = value => `crm_stat_created_date(${value})`
const swap = (line, ...pairs) => pairs.reduce((text, [from, to]) => { if (!text.includes(from)) throw Error(from); return text.replaceAll(from, () => to) }, line)
const change = (line, ...pairs) => [line, swap(line, ...pairs)]
const inMonth = table => [`${table}service_date >= $1::date and ${table}service_date < (`, `${indy(`${table}created_at`)} >= $1::date and ${indy(`${table}created_at`)} < (`]
export const edits = [
  change('  `create or replace function crm_refresh_statistics(target date) returns void language plpgsql as $$', ['  `create or replace function crm_refresh',
    "  `create or replace function crm_stat_created_date(created timestamptz) returns date language sql immutable as $$ select (created at time zone 'America/Indiana/Indianapolis')::date $$`, `create or replace function crm_refresh"]),
  change('        select j.id, extract(day from j.service_date)::integer as day,', ['j.service_date', indy('j.created_at')]),
  change("        from jobs j where j.service_date>=target and j.service_date<(target+interval '1 month') and j.status<>'canceled'", ['j.service_date', indy('j.created_at')]),
  change("    if TG_OP='UPDATE' and row(OLD.service_date,OLD.status,OLD.invoice,OLD.finance_items,OLD.payments,OLD.booking_source,OLD.booking_source_detail)", ['OLD.service_date', 'OLD.created_at']),
  change('      is not distinct from row(NEW.service_date,NEW.status,NEW.invoice,NEW.finance_items,NEW.payments,NEW.booking_source,NEW.booking_source_detail) then return NEW; end if;', ['NEW.service_date', 'NEW.created_at']),
  change("    if TG_OP<>'INSERT' then perform crm_refresh_statistics(OLD.service_date); end if;", ['OLD.service_date', indy('OLD.created_at')]),
  change("    if TG_OP='INSERT' or (TG_OP='UPDATE' and date_trunc('month',NEW.service_date) is distinct from date_trunc('month',OLD.service_date)) then", ['NEW.service_date', indy('NEW.created_at')], ['OLD.service_date', indy('OLD.created_at')]),
  change('      perform crm_refresh_statistics(NEW.service_date);', ['NEW.service_date', indy('NEW.created_at')]),
  change("    if TG_OP<>'INSERT' then select service_date into target from jobs where id=OLD.job_id; perform crm_refresh_statistics(target); end if;", ['service_date', indy('created_at')]),
  change('      select service_date into target from jobs where id=NEW.job_id; perform crm_refresh_statistics(target);', ['service_date', indy('created_at')]),
  change("  `select crm_refresh_statistics(month) from (select distinct date_trunc('month',service_date)::date as month from jobs where service_date is not null) months`,", ["'month',service_date", `'month',${indy('created_at')}`], ['service_date is', 'created_at is']),
  ['  `insert into crm_statistics_schema(version) values(6) on conflict do nothing`',
    `  \`delete from crm_monthly_statistics where month>${indy('now()')} and crm_stat_number(report->>'orders')=0 and crm_stat_number(report->>'received')=0 and crm_stat_number(report->>'receivedParts')=0\`, \`insert into crm_statistics_schema(version) values(7) on conflict do nothing\`, \`delete from crm_statistics_schema where version=6\``],
  change('      const version3 = await sql.query("select version from crm_statistics_schema where version=6");', ['where version=6', 'where version=7 and not exists(select 1 from crm_statistics_schema where version=6)']),
  change("  return sql.query(`select to_char(service_date,'YYYY-MM') as month,", ['service_date', indy('created_at')]),
  change('    from jobs where service_date is not null group by 1 order by 1 desc`);', ['service_date', 'created_at']),
  change("  const orders = await sql.query(`select j.id,j.customer,j.appliance,to_char(j.service_date,'YYYY-MM-DD') as service_date,j.status", [',j.status', `,to_char(${indy('j.created_at')},'YYYY-MM-DD') as created_on,j.status`]),
  change("    from jobs j where j.service_date >= $1::date and j.service_date < ($1::date + interval '1 month')", inMonth('j.')),
  change('    order by j.service_date desc,j.id`, [month + "-01"]);', ['service_date', 'created_at']),
  change("  const orders = await sql.query(`select id,customer,appliance,to_char(service_date,'YYYY-MM-DD') as service_date,status", ['  const', '  await ensureStatistics(sql); const'], [',status', `,to_char(${indy('created_at')},'YYYY-MM-DD') as created_on,status`]),
  change("    from jobs where service_date >= $1::date and service_date < ($1::date + interval '1 month')", inMonth('')),
  change('    order by service_date desc,id`, [month + "-01", status]);', ['service_date', 'created_at']),
]

export function applyPatch(live) {
  if (live.includes('crm_stat_created_date')) throw Error('already in the live bundle')
  for (const [from] of edits) if (live.split(`\n${from}\n`).length !== 2) throw Error(`not a line found exactly once in the live bundle: ${from.trim().slice(0, 90)}`)
  const out = edits.reduce((text, [from, to]) => text.replace(`\n${from}\n`, () => `\n${to}\n`), live)
  if (edits.reduce((text, [from, to]) => text.replace(`\n${to}\n`, () => `\n${from}\n`), out) !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') console.log(JSON.stringify(edits))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyPatch(live)
    writeFileSync(process.argv[3], out)
    console.log('ok, statistics by the day of creation', edits.length, live.length, out.length)
  }
}
