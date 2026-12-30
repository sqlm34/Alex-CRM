import { type McpEnv, resource } from './security'

type Query = (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>
export type HealthDependencies = {
  query: Query
  alert(subject: string, text: string): Promise<void>
  /** Returns what is wrong in plain words, or an empty string. */
  selfCheck(): Promise<string>
}
const readable: Record<string, string> = {
  createBooking: 'preparing a booking', getAvailableSlots: 'showing free times', checkServiceArea: 'checking the ZIP code',
  '/mcp/confirm/guest/details': 'opening the confirmation page', '/mcp/confirm/guest/finish': 'saving the booking', '/mcp/confirm/guest/problem': 'the "not a robot" check on the confirmation page', '/mcp': 'answering ChatGPT', '/mcp/claude': 'answering Claude',
  self_check: 'the daily check',
}
/** Lets an order carry the source "Claude". Does nothing once that is allowed, and leaves the rule as it was if any order would break it. */
export async function allowClaudeSource(query: Query) {
  await query(`do $$ begin
    if exists(select 1 from pg_constraint where conrelid='jobs'::regclass and conname='jobs_booking_source_detail_check' and pg_get_constraintdef(oid) not like '%claude_assistant%') then
      perform set_config('lock_timeout','3000ms',true);
      alter table jobs drop constraint jobs_booking_source_detail_check;
      alter table jobs add constraint jobs_booking_source_detail_check check (booking_source_detail is null
        or booking_source_detail in ('actions_center','voice_assistant','phone_assistant','mcp_assistant','claude_assistant'));
    end if; end $$`)
}
/** Runs with the five-minute schedule: one self-check a day, and one email to the owner when booking through ChatGPT or Claude breaks. */
export async function watchMcp(deps: HealthDependencies) {
  await allowClaudeSource(deps.query).catch(error => console.error('Claude source not allowed yet:', (error as { code?: string })?.code || 'error'))
  const [checked] = await deps.query("select 1 as found from mcp_audit where tool='self_check' and created_at>now()-interval '1 day' limit 1")
  if (!checked) {
    await deps.query("insert into mcp_audit(tool,outcome) values('self_check','started')")
    const problem = await deps.selfCheck().catch(error => `the check itself stopped (${(error as Error)?.name || 'Error'})`)
    if (problem) await deps.query("insert into mcp_audit(tool,outcome) values('self_check',$1)", [`failed:${problem.slice(0, 200)}`])
  }
  const failures = await deps.query(`select tool,substr(outcome,8) as code,count(*)::int as times from mcp_audit
    where outcome like 'failed:%' and created_at>now()-interval '30 minutes' group by 1,2 order by 3 desc limit 10`)
  if (!failures.length) return 'ok'
  const [told] = await deps.query("select 1 as found from mcp_audit where tool='owner_alert' and created_at>now()-interval '6 hours' limit 1")
  if (told) return 'already told'
  await deps.alert('Booking through ChatGPT or Claude has a problem', ['Booking through ChatGPT or Claude stopped working for at least one request in the last 30 minutes:', '',
    ...failures.map(row => `- ${readable[String(row.tool)] || row.tool}: ${row.code} (${row.times})`), '',
    'Orders already in the CRM are not affected. The website and Emily work separately.', 'The next email about this comes in 6 hours at the earliest.'].join('\n'))
  await deps.query("insert into mcp_audit(tool,outcome) values('owner_alert','sent')")
  return 'told'
}
/** The same requests a guest's chat makes, up to the free times. It never prepares or saves a booking. */
export async function selfCheckMcp(env: McpEnv, send: (request: Request) => Promise<Response>, zips: string[]) {
  const url = resource(env)
  const call = async (method: string, params: Record<string, unknown> = {}, path = '/mcp') => {
    const response = await send(new Request(`${url.origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }))
    return { status: response.status, body: await response.json() as { result?: { tools?: { name: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> } } }
  }
  const list = await call('tools/list')
  if (list.status !== 200 || !list.body.result?.tools?.some(tool => tool.name === 'createBooking')) return `the list of tools (${list.status})`
  if (env.MCP_GUEST_BOOKING_ENABLED === 'true') {
    const page = await send(new Request(`${url.origin}/mcp/confirm/guest`))
    if (page.status !== 200) return `the confirmation page (${page.status})`
    const claude = await call('tools/list', {}, '/mcp/claude')
    if (claude.status !== 200 || !claude.body.result?.tools?.some(tool => tool.name === 'createBooking')) return `the list of tools for Claude (${claude.status})`
  }
  const services = await call('tools/call', { name: 'getServices', arguments: {} })
  const [appliance] = (services.body.result?.structuredContent?.appliances || []) as string[]
  if (!appliance || !zips[0]) return 'the list of services'
  const slots = await call('tools/call', { name: 'getAvailableSlots', arguments: { zip: zips[0], address: 'Daily self-check, no customer', date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    service: { appliance, issue: 'Daily self-check', diagnosis: 'unknown', requestedService: 'repair' } } })
  if (!Array.isArray(slots.body.result?.structuredContent?.windows)) return `free times (${slots.body.result?.structuredContent?.error || slots.status})`
  return ''
}
export async function ownerMail(env: { RESEND_API_KEY?: string; INVOICE_FROM_EMAIL?: string; BOOKING_NOTIFY_EMAIL?: string }, subject: string, text: string) {
  if (!env.RESEND_API_KEY || !env.INVOICE_FROM_EMAIL) throw new Error('alert_email_unavailable')
  const response = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.INVOICE_FROM_EMAIL, to: [env.BOOKING_NOTIFY_EMAIL || 'alexeasyrepair@gmail.com'], subject: `[ChatGPT, Claude] ${subject}`, text }) })
  if (!response.ok) throw new Error('alert_email_failed')
}
