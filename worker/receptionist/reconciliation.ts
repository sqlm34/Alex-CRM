import { liveModeAllowed } from './mode'
import { limitedBody, retellCall, retellMetrics } from './retell'

type Sql = { query: (sql: string, values?: unknown[]) => Promise<Record<string, unknown>[]> }
type RecoveryEnv = {
  AI_RECEPTIONIST_ENABLED?: string
  AI_RECEPTIONIST_DEPLOYMENT?: string
  AI_RECEPTIONIST_LIVE_ENABLED?: string
  RETELL_WEBHOOK_API_KEY?: string
  RETELL_AGENT_ID?: string
  RETELL_TEST_PHONE?: string
}

// A separate event is an atomic lease and an audit record, never a push event.
// Only existing signed phone-call rows qualify. No jobs, callbacks, summaries,
// notification events, raw provider responses or customer data are created.
export async function reconcileRetellCalls(sql: Sql, env: RecoveryEnv, fetcher: typeof fetch = fetch, now = Date.now()) {
  const result = { checked: 0, recovered: 0, deferred: 0, failed: 0 }
  if (env.AI_RECEPTIONIST_ENABLED !== 'true' || !liveModeAllowed(env) || !env.RETELL_WEBHOOK_API_KEY || !env.RETELL_AGENT_ID || !env.RETELL_TEST_PHONE) return result
  const [configuration] = await sql.query('select settings from receptionist_settings where singleton=true')
  const settings = configuration?.settings as { enabled?: boolean; testMode?: boolean } | undefined
  if (!settings?.enabled || settings.testMode !== false) return result
  const rows = await sql.query(`select c.id,c.provider_call_id,c.caller_phone,c.started_at
    from receptionist_calls c left join receptionist_events r on r.event_key=c.id||':provider_reconcile'
    where c.provider='retell' and c.id='retell:'||c.provider_call_id
      and c.started_at<now()-interval '5 minutes' and c.started_at>now()-interval '7 days'
      and not exists(select 1 from receptionist_web_sessions w where w.provider_call_id=c.provider_call_id)
      and not exists(select 1 from receptionist_deleted_calls d where d.call_id=c.id)
      and not exists(select 1 from receptionist_events e where e.call_id=c.id and e.event_type='call_analyzed')
      and (r.event_key is null or (r.event_type<>'call_reconciled' and r.created_at<now()-interval '15 minutes'))
    order by r.created_at asc nulls first,c.started_at asc limit 6`)
  for (const row of rows) {
    const key = `${row.id}:provider_reconcile`
    const [lease] = await sql.query(`insert into receptionist_events(event_key,call_id,event_type)
      select $1,$2,'call_reconcile_checking' where exists(select 1 from receptionist_calls where id=$2)
        and not exists(select 1 from receptionist_deleted_calls where call_id=$2)
      on conflict(event_key) do update set event_type='call_reconcile_checking',created_at=now()
      where receptionist_events.event_type<>'call_reconciled' and receptionist_events.created_at<now()-interval '15 minutes'
      returning event_key`, [key, row.id])
    if (!lease) continue
    result.checked++
    let status = 'call_reconcile_failed'
    try {
      if (typeof row.provider_call_id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(row.provider_call_id)) throw Error('Invalid stored call')
      const response = await fetcher(`https://api.retellai.com/v2/get-call/${encodeURIComponent(row.provider_call_id)}`, {
        method: 'GET', headers: { Authorization: `Bearer ${env.RETELL_WEBHOOK_API_KEY}` },
        redirect: 'manual', signal: AbortSignal.timeout(8000),
      })
      if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json')) throw Error('Provider unavailable')
      // Get Call can contain a long transcript. It is read with a hard bound,
      // never persisted or logged; only whitelisted numeric metrics survive.
      const provider = JSON.parse(await limitedBody(new Request('https://internal.invalid', {
        method: 'POST', body: response.body, duplex: 'half',
      } as RequestInit), 8 * 1024 * 1024))
      const call = retellCall(provider, env.RETELL_AGENT_ID, env.RETELL_TEST_PHONE)
      if (call.id !== row.provider_call_id || call.caller !== row.caller_phone) throw Error('Provider identity mismatch')
      const metrics = retellMetrics(provider, now)
      const savedStart = new Date(String(row.started_at)).getTime()
      if (!metrics.startedAt || !Number.isFinite(savedStart) || Math.abs(Date.parse(metrics.startedAt) - savedStart) > 2000) throw Error('Provider start mismatch')
      if (!call.ended) { status = 'call_reconcile_ongoing'; result.deferred++; continue }
      if (!metrics.endedAt || metrics.durationMs === null) throw Error('Missing terminal evidence')
      const updated = await sql.query(`update receptionist_calls c set
        ended_at=$2::timestamptz,duration_ms=$3::bigint,
        cost_cents=coalesce($4::numeric,c.cost_cents),latency_ms=coalesce($5::numeric,c.latency_ms),
        disconnect_reason=coalesce($6::text,c.disconnect_reason),
        outcome=case when c.outcome='in_progress' then 'ended' else c.outcome end
        where c.id=$1 and c.provider='retell' and c.provider_call_id=$7
          and c.caller_phone=$8 and c.started_at=$9::timestamptz
          and not exists(select 1 from receptionist_deleted_calls d where d.call_id=c.id)
          and not exists(select 1 from receptionist_events e where e.call_id=c.id and e.event_type='call_analyzed')
        returning c.id`, [row.id, metrics.endedAt, metrics.durationMs, metrics.costCents, metrics.latencyMs,
        metrics.disconnectReason, row.provider_call_id, row.caller_phone, row.started_at])
      if (updated.length) result.recovered++
      status = metrics.costCents === null ? 'call_reconcile_waiting_metrics' : 'call_reconciled'
      if (metrics.costCents === null) result.deferred++
    } catch {
      // Never log provider bodies, authentication material, phone numbers or IDs.
      result.failed++
    } finally {
      await sql.query("update receptionist_events set event_type=$2 where event_key=$1 and event_type='call_reconcile_checking'", [key, status])
    }
  }
  if (result.checked) console.info('Receptionist recovery', JSON.stringify(result))
  return result
}

export async function reconciliationHealth(sql: Sql) {
  const [health] = await sql.query(`select
    count(*) filter(where event_type='call_reconciled')::int as recovered_calls,
    count(*) filter(where event_type='call_reconcile_failed')::int as failed_checks,
    count(*) filter(where event_type in ('call_reconcile_checking','call_reconcile_ongoing','call_reconcile_waiting_metrics'))::int as pending_checks,
    max(created_at) as last_check_at
    from receptionist_events where event_key like '%:provider_reconcile'`)
  return health
}
