import type { NeonQueryFunction } from '@neondatabase/serverless'
import { ReceptionistError } from '../../shared/receptionist'

type Sql = Pick<NeonQueryFunction<false, false>, 'query'>

// Statements end with semicolons: scripts/calls-badge-live-patch.mjs puts this code on one line.
/** One row per CRM user: the start time of the newest call that user has seen on the Calls page. Calls and callbacks themselves are not changed. */
async function ensureCallsSeen(sql: Sql) {
  await sql.query('create table if not exists receptionist_calls_seen (user_id text primary key, seen_at timestamptz not null, updated_at timestamptz not null default now())');
}

/** Calls that came after the last seen one. Until the page is opened for the first time: today's calls. */
export async function newCalls(sql: Sql, userId: string) {
  await ensureCallsSeen(sql);
  const [row] = await sql.query(`select count(*)::int as new_calls from receptionist_calls where started_at > coalesce((select seen_at from receptionist_calls_seen where user_id=$1), date_trunc('day', now() at time zone 'America/Indiana/Indianapolis') at time zone 'America/Indiana/Indianapolis')`, [userId]);
  return Number(row.new_calls);
}

/** The newest call on the opened page counts as seen, with everything before it. It never moves back. */
export async function markCallsSeen(sql: Sql, userId: string, callId: unknown) {
  if (typeof callId !== 'string' || !callId || callId.length > 200) throw new ReceptionistError('Invalid call');
  await ensureCallsSeen(sql);
  await sql.query('insert into receptionist_calls_seen as s (user_id,seen_at) select $1,started_at from receptionist_calls where id=$2 on conflict (user_id) do update set seen_at=greatest(s.seen_at,excluded.seen_at),updated_at=now()', [userId, callId]);
  return { new_calls: await newCalls(sql, userId) };
}
