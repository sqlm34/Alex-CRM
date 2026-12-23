import type { NeonQueryFunction } from '@neondatabase/serverless'

// After each phone call, email the owner one plain-text "call review" with the
// Retell transcript, tool calls and post-call analysis, so every call can be
// reviewed and the assistant's prompt improved. On by default (owner approved
// Dec 23 2026, no new Worker variable needed); kill switch:
// AI_RECEPTIONIST_REVIEW_EMAIL_ENABLED='false'. Read-only toward Retell.

export type CallReviewEnv = {
  AI_RECEPTIONIST_REVIEW_EMAIL_ENABLED?: string
  RETELL_WEBHOOK_API_KEY?: string
  RETELL_API_KEY?: string
  RESEND_API_KEY?: string
  INVOICE_FROM_EMAIL?: string
  BOOKING_NOTIFY_EMAIL?: string
}

export const CALL_REVIEW_MARKER = '[Emily call review]'
const TRANSCRIPT_LIMIT = 60000
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const text = (v: unknown, max = 2000) => typeof v === 'string' ? v.replace(/\r/g, '').slice(0, max) : ''

export function callReviewEnabled(env: CallReviewEnv) {
  return env.AI_RECEPTIONIST_REVIEW_EMAIL_ENABLED !== 'false' && Boolean(env.RETELL_WEBHOOK_API_KEY || env.RETELL_API_KEY)
    && Boolean(env.RESEND_API_KEY && env.INVOICE_FROM_EMAIL)
}

function indianapolisTime(ms: unknown) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'unknown'
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Indiana/Indianapolis', year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date(ms))
}
function duration(ms: unknown) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return 'unknown'
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
function seconds(v: unknown) {
  return typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(1)}s` : ''
}

// Retell transcript_with_tool_calls: utterances {role, content, words?} and
// tool entries {role:'tool_call_invocation'|'tool_call_result', name, arguments, content}.
export function transcriptLines(call: Record<string, unknown>) {
  const items = Array.isArray(call.transcript_with_tool_calls) ? call.transcript_with_tool_calls
    : Array.isArray(call.transcript_object) ? call.transcript_object : null
  if (!items) return text(call.transcript, TRANSCRIPT_LIMIT)
  const lines: string[] = []
  for (const raw of items) {
    const item = record(raw)
    const role = String(item.role || '')
    const words = Array.isArray(item.words) ? item.words.map(record) : []
    const at = words.length ? seconds(words[0].start) : ''
    if (role === 'agent' || role === 'user') {
      lines.push(`${at ? `[${at}] ` : ''}${role === 'agent' ? 'Emily' : 'Caller'}: ${text(item.content, 4000)}`)
    } else if (role === 'tool_call_invocation') {
      lines.push(`  -> tool ${text(item.name, 80)}(${text(item.arguments, 600)})`)
    } else if (role === 'tool_call_result') {
      lines.push(`  <- result: ${text(item.content, 600)}`)
    }
  }
  const joined = lines.join('\n')
  return joined.length > TRANSCRIPT_LIMIT ? `${joined.slice(0, TRANSCRIPT_LIMIT)}\n[transcript cut]` : joined
}

export type CrmCallFacts = { id: string; outcome?: string | null; job_id?: string | null; summary?: string | null; callback_reason?: string | null; caller_phone?: string | null }

export function callReviewEmail(value: unknown, crm: CrmCallFacts) {
  const call = record(value)
  const analysis = record(call.call_analysis)
  const custom = record(analysis.custom_analysis_data)
  const outcome = crm.job_id ? 'booked' : crm.outcome === 'callback_requested' ? 'callback requested' : 'no booking'
  const when = indianapolisTime(call.start_timestamp)
  const lines = [
    `${CALL_REVIEW_MARKER} Phone call with Emily (Retell AI). Automatic message from the CRM for call review.`,
    '',
    `CRM call: ${crm.id}`,
    `Retell call: ${text(call.call_id, 100)}`,
    `Started: ${when} (Indianapolis)`,
    `Duration: ${duration(call.duration_ms ?? (typeof call.end_timestamp === 'number' && typeof call.start_timestamp === 'number' ? call.end_timestamp - call.start_timestamp : null))}`,
    `Caller: ${text(crm.caller_phone || call.from_number, 30)}`,
    `Agent version: ${call.agent_version ?? 'unknown'}`,
    `Ended by: ${text(call.disconnection_reason, 80) || 'unknown'}`,
    `CRM outcome: ${outcome}${crm.job_id ? ` (job ${crm.job_id})` : ''}`,
    crm.callback_reason ? `Callback reason: ${text(crm.callback_reason, 1200)}` : null,
    `Retell: successful=${analysis.call_successful ?? 'n/a'}, sentiment=${text(analysis.user_sentiment, 40) || 'n/a'}, voicemail=${analysis.in_voicemail ?? 'n/a'}`,
    analysis.call_summary ? `Retell summary: ${text(analysis.call_summary, 2000)}` : null,
    Object.keys(custom).length ? `Retell custom analysis: ${JSON.stringify(custom).slice(0, 2000)}` : null,
    crm.summary ? `Emily's saved summary: ${text(crm.summary, 2000)}` : null,
    '',
    '--- Transcript ---',
    transcriptLines(call) || '(no transcript)',
  ].filter(line => line !== null)
  const subject = `${CALL_REVIEW_MARKER} ${when} · ${duration(call.duration_ms)} · ${outcome} · v${call.agent_version ?? '?'}`
  return { subject, text: lines.join('\n') }
}

type Deps = {
  fetchCall: (providerCallId: string) => Promise<unknown>
  send: (message: { subject: string; text: string }) => Promise<void>
}

export async function processCallReviewEmails(sql: NeonQueryFunction<false, false>, deps: Deps, limit = 5) {
  // A send that never confirmed is not repeated: the owner may already have it.
  await sql.query("update receptionist_events set event_type='call_review_unknown' where event_type='call_review_sending' and created_at<now()-interval '10 minutes'")
  const candidates = await sql.query(`select c.id,c.provider_call_id,c.caller_phone,c.outcome,c.job_id,c.summary,c.started_at,c.ended_at,b.reason as callback_reason
    from receptionist_calls c left join receptionist_callbacks b on b.call_id=c.id
    where c.provider='retell' and c.started_at>now()-interval '2 days'
      and (c.ended_at<now()-interval '90 seconds' or c.started_at<now()-interval '30 minutes')
      and not exists(select 1 from receptionist_web_sessions w where w.provider_call_id=c.provider_call_id)
      and not exists(select 1 from receptionist_events e where e.event_key=c.id||':call_review')
    order by c.started_at limit $1`, [limit])
  let sent = 0
  for (const row of candidates) {
    const key = `${row.id}:call_review`
    const [claimed] = await sql.query(`insert into receptionist_events(event_key,call_id,event_type) values($1,$2,'call_review_sending')
      on conflict do nothing returning event_key`, [key, row.id])
    if (!claimed) continue
    try {
      const call = record(await deps.fetchCall(String(row.provider_call_id)))
      const status = String(call.call_status || '')
      const endedMs = typeof call.end_timestamp === 'number' ? call.end_timestamp : null
      const analysisReady = Object.keys(record(call.call_analysis)).length > 0
      const fresh = endedMs !== null && Date.now() - endedMs < 10 * 60_000
      if (!['ended', 'error'].includes(status) || (!analysisReady && fresh)) {
        // Not finished or analysis still running: release the claim and try on a later run.
        await sql.query("delete from receptionist_events where event_key=$1 and event_type='call_review_sending'", [key])
        continue
      }
      await deps.send(callReviewEmail(call, row as CrmCallFacts))
      await sql.query("update receptionist_events set event_type='call_review_sent' where event_key=$1", [key])
      sent++
    } catch (error) {
      // Retry on later runs; give up on calls older than 6 hours so a bad call can't loop for days.
      await sql.query(`update receptionist_events set event_type='call_review_failed' where event_key=$1 and event_type='call_review_sending' and $2::timestamptz<now()-interval '6 hours'`, [key, row.started_at])
      await sql.query("delete from receptionist_events where event_key=$1 and event_type='call_review_sending'", [key])
      console.error('Call review email failed', error instanceof Error ? error.message : 'unknown')
    }
  }
  return { sent }
}

export async function sendCallReviewEmails(sql: NeonQueryFunction<false, false>, env: CallReviewEnv) {
  if (!callReviewEnabled(env)) return { sent: 0 }
  const key = env.RETELL_WEBHOOK_API_KEY || env.RETELL_API_KEY || ''
  const to = (env.BOOKING_NOTIFY_EMAIL || 'alexeasyrepair@gmail.com').trim()
  return processCallReviewEmails(sql, {
    fetchCall: async id => {
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Invalid call id')
      const result = await fetch(`https://api.retellai.com/v2/get-call/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000), redirect: 'manual' })
      if (!result.ok) throw new Error(`Retell get-call ${result.status}`)
      return result.json()
    },
    send: async message => {
      const result = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.INVOICE_FROM_EMAIL, to: [to], subject: message.subject, text: message.text }) })
      if (!result.ok) throw new Error(`Resend ${result.status}`)
    },
  })
}
