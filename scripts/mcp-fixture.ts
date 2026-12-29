import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'
import { createBackend } from '../worker/mcp/backend'
import { defaultReceptionistSettings } from '../shared/receptionist'

export const owner = { id: 'owner', phone: '+13175550142', scopes: ['booking:create', 'booking:read', 'booking:cancel'] }
export async function fixture() {
  let db: Pick<PGlite, 'exec' | 'query' | 'transaction' | 'close'>
  if (process.env.MCP_TEST_PG_PORT) {
    const schema = `mcp_test_${crypto.randomUUID().replaceAll('-', '')}`
    const pool = new pg.Pool({ host: '127.0.0.1', port: Number(process.env.MCP_TEST_PG_PORT), user: 'webhook_test', password: 'local-test-only', database: 'webhook_test', options: `-c search_path=${schema}`, max: 8 })
    await pool.query(`create schema ${schema}`)
    db = {
      exec: (sql: string) => pool.query(sql), query: (sql: string, values: unknown[]) => pool.query(sql, values),
      transaction: async (run: any) => {
        for (let attempt = 0; attempt < 3; attempt++) {
          const client = await pool.connect()
          try {
            await client.query('begin isolation level serializable')
            const result = await run({ query: (sql: string, values: unknown[]) => client.query(sql, values) })
            await client.query('commit'); return result
          } catch (error) {
            await client.query('rollback')
            if (!['40001', '40P01'].includes((error as any).code) || attempt === 2) throw error
          } finally { client.release() }
        }
      },
      close: async () => { await pool.query(`drop schema ${schema} cascade`); await pool.end() },
    } as unknown as typeof db
  } else { db = new PGlite() }
  await db.exec(`create table jobs(id text primary key,customer text,phone text,email text,address text,appliance text,issue text,
    details text,job_text text,service_date date,service_window text,status text,invoice numeric,paid boolean,finance_items jsonb,
    payments jsonb,model_photo_attachments jsonb,lat numeric,lng numeric,created_by_user_id text,booking_source text,booking_source_detail text);
    create table booking_sessions(id text primary key,job_id text,created_at timestamptz default now(),updated_at timestamptz default now());
    create table booking_risk_events(id text primary key,session_id text,job_id text,event text,risk_score int,decision text,reasons jsonb);
    create table availability_blocks(blocked_date date,all_day boolean,service_window text);
    create table receptionist_settings(singleton boolean primary key,settings jsonb,revision int);`)
  await db.exec(readFileSync(new URL('../migrations/2026-09-09_add_booking_requests.sql', import.meta.url), 'utf8').replaceAll('public.', ''))
  await db.exec(readFileSync(new URL('../migrations/2026-10-25_mcp_booking.sql', import.meta.url), 'utf8'))
  await db.query('insert into receptionist_settings values(true,$1::jsonb,0)', [JSON.stringify({ ...defaultReceptionistSettings,
    serviceZips: ['46032', '46240'], zipOnlyZips: ['46032'], diagnosticFee: '$89', transferPhone: '+13175550143', publicPhone: '+14632488429' })])
  const notifications: unknown[] = []
  const deps = {
    query: async (text: string, values?: unknown[]) => (await db.query(text, values)).rows as any[],
    transaction: async <T>(run: (query: any) => Promise<T>) => db.transaction(async tx => run(async (text: string, values?: unknown[]) => (await tx.query(text, values)).rows)),
    availability: async () => ['9:00 AM - 11:00 AM'], leadTime: () => {},
    locate: async () => { throw Error('Geocoder down') },
    createSession: async () => { const id = crypto.randomUUID(); await db.query('insert into booking_sessions(id) values($1)', [id]); return id },
    checkRisk: async () => {}, newJobId: () => `J-${crypto.randomUUID()}`, notify: (job: unknown) => { notifications.push(job) },
    notificationEnv: {}, confirmationUrl: 'https://example.com/mcp/confirm',
  }
  const backend = createBackend(deps)
  const approve = async (details: any, action: 'createBooking' | 'cancelBooking' = 'createBooking') => backend.approve({ action, details, device_id: 'test-device-123', started_at: Date.now() - 20000, turnstile_token: 'synthetic', website: '' }, owner, new Request('https://example.com'))
  return { db, backend, deps, approve, notifications }
}
