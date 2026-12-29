// Clients who have no order in the CRM yet (brought from Workiz). They live in their own table on purpose: a row in `jobs`
// would count in statistics, go to Nestwise and be copied to Workiz as a visit. Nothing here messages anyone.
type DirectorySql = { query: (query: string, params?: unknown[]) => Promise<unknown> }
type DirectoryClient = { customer: string; phone: string; email: string; address: string; source_id: string }

const clientText = (value: unknown, limit: number) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '').replace(/\s+/g, ' ').trim().slice(0, limit)

export function clientPhoneDigits(value: string) {
  const digits = value.replace(/\D/g, '')
  const phone = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return phone.length === 10 ? phone : ''
}

export async function ensureClientDirectory(sql: DirectorySql) {
  await sql.query(`create table if not exists crm_clients (
    id text primary key, customer text not null, phone text not null default '', phone_digits text not null default '',
    email text not null default '', address text not null default '', source text not null, source_id text not null,
    import_batch text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
    unique (source, source_id)
  )`)
}

export async function listDirectoryClients(sql: DirectorySql) {
  await ensureClientDirectory(sql)
  return sql.query('select id, customer, phone, email, address, source, source_id, import_batch, created_at from crm_clients order by lower(customer), id')
}

// Only adds. A client already known by phone, in an order or in this table at the same house number, is skipped, not changed.
export async function importDirectoryClients(sql: DirectorySql, payload: { source?: unknown; batch?: unknown; dry_run?: unknown; clients?: unknown }) {
  const source = clientText(payload.source, 40), batch = clientText(payload.batch, 60)
  if (!/^[a-z0-9-]+$/.test(source) || !/^[a-z0-9-]+$/.test(batch)) throw new DirectoryInputError('Source and batch are required')
  if (!Array.isArray(payload.clients) || !payload.clients.length || payload.clients.length > 500) throw new DirectoryInputError('Send from 1 to 500 clients')
  const clients = payload.clients.map((row): DirectoryClient => {
    const value = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>
    return { customer: clientText(value.customer, 200), phone: clientText(value.phone, 40), email: clientText(value.email, 200),
      address: clientText(value.address, 300), source_id: clientText(value.source_id, 60) }
  })
  const bad = clients.find(client => !client.customer || !client.source_id || !(client.phone || client.email || client.address))
  if (bad) throw new DirectoryInputError(`A client without a name, number or contact: ${bad.source_id || '?'}`)
  await ensureClientDirectory(sql)
  const phonesInJobs = new Set((await sql.query('select distinct phone from jobs') as { phone: string | null }[]).map(row => clientPhoneDigits(row.phone || '')).filter(Boolean))
  const known = await sql.query('select phone_digits, address, source, source_id from crm_clients') as { phone_digits: string; address: string; source: string; source_id: string }[]
  const house = (address: string) => address.match(/^\d+/)?.[0] || address.toLowerCase()
  const places = new Set(known.filter(row => row.phone_digits).map(row => `${row.phone_digits}|${house(row.address)}`))
  const ids = new Set(known.filter(row => row.source === source).map(row => row.source_id))
  const skipped: { source_id: string; reason: string }[] = [], fresh: (DirectoryClient & { digits: string })[] = []
  for (const client of clients) {
    const digits = clientPhoneDigits(client.phone), place = `${digits}|${house(client.address)}`
    const reason = ids.has(client.source_id) ? 'already imported' : digits && phonesInJobs.has(digits) ? 'has an order' : digits && places.has(place) ? 'same phone and house' : ''
    if (reason) { skipped.push({ source_id: client.source_id, reason }); continue }
    ids.add(client.source_id)
    if (digits) places.add(place)
    fresh.push({ ...client, digits })
  }
  if (payload.dry_run === true || !fresh.length) return { added: 0, would_add: fresh.length, skipped }
  const rows = await sql.query(`insert into crm_clients (id, customer, phone, phone_digits, email, address, source, source_id, import_batch)
    select 'client:' || $1::text || ':' || c.source_id, c.customer, c.phone, c.digits, c.email, c.address, $1::text, c.source_id, $2::text
    from jsonb_to_recordset($3::jsonb) as c(customer text, phone text, digits text, email text, address text, source_id text)
    on conflict do nothing returning id`, [source, batch, JSON.stringify(fresh)]) as { id: string }[]
  return { added: rows.length, would_add: fresh.length, skipped }
}

export async function updateDirectoryClient(sql: DirectorySql, id: string, payload: Record<string, unknown>) {
  const customer = clientText(payload.customer, 200), phone = clientText(payload.phone, 40)
  if (!customer) throw new DirectoryInputError('Client name is required')
  await ensureClientDirectory(sql)
  const rows = await sql.query(`update crm_clients set customer = $2, phone = $3, phone_digits = $4, email = $5, address = $6, updated_at = now()
    where id = $1 returning id, customer, phone, email, address, source, source_id, import_batch, created_at`,
  [id, customer, phone, clientPhoneDigits(phone), clientText(payload.email, 200), clientText(payload.address, 300)]) as unknown[]
  return rows[0] || null
}

// The way back: removes exactly the clients of one import and nothing else.
export async function removeDirectoryImport(sql: DirectorySql, batch: string) {
  await ensureClientDirectory(sql)
  const rows = await sql.query('delete from crm_clients where import_batch = $1 returning id', [batch]) as unknown[]
  return rows.length
}

export class DirectoryInputError extends Error {}

// Owner only: the caller checks the session before this.
export async function clientDirectoryRoute(sql: DirectorySql, request: Request, pathname: string): Promise<{ value: unknown; status: number }> {
  try {
    if (pathname === '/api/clients' && request.method === 'GET') return { value: await listDirectoryClients(sql), status: 200 }
    if (pathname === '/api/clients/import' && request.method === 'POST') {
      return { value: await importDirectoryClients(sql, await request.json() as Record<string, unknown>), status: 200 }
    }
    const undo = pathname.match(/^\/api\/clients\/import\/([a-z0-9-]+)$/)
    if (undo && request.method === 'DELETE') return { value: { removed: await removeDirectoryImport(sql, undo[1]) }, status: 200 }
    const one = pathname.match(/^\/api\/clients\/(client(?::|%3A)[^/]+)$/i)
    if (one && request.method === 'PATCH') {
      const saved = await updateDirectoryClient(sql, decodeURIComponent(one[1]), await request.json() as Record<string, unknown>)
      return saved ? { value: saved, status: 200 } : { value: { error: 'Client not found' }, status: 404 }
    }
    return { value: { error: 'Not found' }, status: 404 }
  } catch (error) {
    if (error instanceof DirectoryInputError || error instanceof SyntaxError) return { value: { error: error.message }, status: 400 }
    throw error
  }
}
