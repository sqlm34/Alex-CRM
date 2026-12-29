type Sql = { query(text: string, values?: unknown[]): Promise<Record<string, unknown>[]> }

function blockKey(value: string) {
  const digits = value.replace(/\D/g, '')
  return digits.length === 10 ? `+1${digits}` : digits ? `+${digits}` : ''
}

/**
 * True for a number on the owner's list (CRM > Calls > Emily settings > Blocked numbers), or for the email of an order made with such a number.
 * If the list can't be read, bookings go on as before: one failed lookup must not turn every client away.
 */
export async function isBlockedClient(sql: Sql, phones: string[], email = '') {
  const keys = phones.map(blockKey).filter(Boolean)
  const mail = email.trim().toLowerCase()
  if (!keys.length && !mail) return false
  try {
    const rows = await sql.query(`select b.phone from receptionist_phone_blocks b where b.blocked and (position('|'||b.phone||'|' in $1)>0
      or ($2<>'' and exists(select 1 from jobs j where lower(trim(j.email))=$2 and '+1'||right(regexp_replace(j.phone,'[^0-9]','','g'),10)=b.phone))) limit 1`, [`|${keys.join('|')}|`, mail])
    return rows.length > 0
  } catch {
    console.error('Blocked client lookup failed')
    return false
  }
}
