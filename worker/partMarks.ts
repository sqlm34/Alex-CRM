import type { PartMark, PartMarkName, PartMarks } from '../shared/partMarks'

// The marks Ordered and Got Parts on an order. They live in their own table: nothing here writes to `jobs`, so status, money,
// statistics and the Workiz link never see them.

type PartMarksSql = { query: (query: string, params?: unknown[]) => Promise<unknown> }
type PartMarksRow = { job_id: string; ordered: boolean; got: boolean }
export type PartMarksResult = { status: number; value: unknown }

let partMarksTable: Promise<unknown> | undefined
export async function ensurePartMarks(sql: PartMarksSql) {
  partMarksTable ??= sql.query(`create table if not exists job_part_marks (
    job_id text primary key references jobs(id) on delete cascade,
    ordered_at timestamptz, got_at timestamptz, updated_by text, updated_at timestamptz not null default now()
  )`)
  try { await partMarksTable } catch (error) { partMarksTable = undefined; throw error }
}

const partMarksColumns = 'm.job_id, m.ordered_at is not null as ordered, m.got_at is not null as got'
const partMark = (row?: PartMarksRow): PartMark => ({ ordered: Boolean(row?.ordered), got: Boolean(row?.got) })

/** Every marked order the person may see: the owner all of them, a technician only their own. */
export async function listPartMarks(sql: PartMarksSql, user: { id: string; role: string }): Promise<PartMarksResult> {
  await ensurePartMarks(sql)
  const rows = (await sql.query(`select ${partMarksColumns} from job_part_marks m join jobs on jobs.id = m.job_id
    where (m.ordered_at is not null or m.got_at is not null) and ($1::boolean or jobs.created_by_user_id = $2)`, [user.role === 'owner', user.id])) as PartMarksRow[]
  const marks: PartMarks = {}
  for (const row of rows) marks[row.job_id] = partMark(row)
  return { status: 200, value: { marks } }
}

/** Puts one mark on or takes it off. The other mark stays as it is. The caller has already checked that the person may change this order. */
export async function setPartMark(sql: PartMarksSql, request: Request, jobId: string, userId: string): Promise<PartMarksResult> {
  if (request.method !== 'POST') return { status: 405, value: { error: 'Method not allowed' } }
  const body = (await request.json().catch(() => null)) as { mark?: PartMarkName; on?: unknown } | null
  if ((body?.mark !== 'ordered' && body?.mark !== 'got') || typeof body.on !== 'boolean') return { status: 400, value: { error: 'Choose Ordered or Got Parts' } }
  await ensurePartMarks(sql)
  const column = body.mark === 'ordered' ? 'ordered_at' : 'got_at'
  const rows = (await sql.query(`insert into job_part_marks as m (job_id, ${column}, updated_by) values ($1, case when $2::boolean then now() end, $3)
    on conflict (job_id) do update set ${column} = case when $2::boolean then coalesce(m.${column}, now()) end, updated_by = $3, updated_at = now()
    returning ${partMarksColumns}`, [jobId, body.on, userId])) as PartMarksRow[]
  return { status: 200, value: partMark(rows[0]) }
}
