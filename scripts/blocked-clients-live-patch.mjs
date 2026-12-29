// Refuses bookings from numbers on the owner's block list (docs/workiz-sync.md, "Blocked clients").
// One-line replacements for the live Worker bundle (base: 6fe43acb), for Find and Replace in Cloudflare's editor. Same as the source here.
// Usage from repo root: node scripts/blocked-clients-live-patch.mjs <live-worker.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const lookup = `function blockKey(value) { const digits = value.replace(/\\D/g, ""); return digits.length === 10 ? "+1" + digits : digits ? "+" + digits : ""; } async function isBlockedClient(sql, phones, email = "") { const keys = phones.map(blockKey).filter(Boolean); const mail = email.trim().toLowerCase(); if (!keys.length && !mail) return false; try { const rows = await sql.query("select b.phone from receptionist_phone_blocks b where b.blocked and (position('|'||b.phone||'|' in $1)>0 or ($2<>'' and exists(select 1 from jobs j where lower(trim(j.email))=$2 and '+1'||right(regexp_replace(j.phone,'[^0-9]','','g'),10)=b.phone))) limit 1", ["|" + keys.join("|") + "|", mail]); return rows.length > 0; } catch { console.error("Blocked client lookup failed"); return false; } }`
const step = `if (live && await isBlockedClient(sql, jobPhones(job), String(job.clientInfo?.email ?? ''))) { try { await cancel(job.id); } catch (error) { if (error instanceof WorkizError && [401, 403, 429].includes(error.status)) throw error; summary.failed++; continue; } summary.refused++; await notify(alert, 'A blocked client booked in Workiz', \`\${jobClient(job) || 'A blocked client'} booked in Workiz for \${slot.date}, \${slotWindow(slot)}. The Workiz job was canceled and the time is free again. If you entered this job yourself, unblock the number in the CRM (Calls, Emily settings, Blocked numbers) first and enter it again.\`); continue; }`
const before = (anchor, code) => [anchor, `${code} ${anchor}`]
export const edits = [
  before('async function calculateBookingRisk(sql, {', lookup),
  before('const phonesFromDevice = await countDistinctRows(', 'if (await isBlockedClient(sql, [phone])) { score += 80; reasons.push("The owner blocked this client."); }'),
  before('const combinedRisk = {', 'if (await isBlockedClient(sql, [], email)) { risk.score += 80; risk.decision = "BLOCK"; risk.reasons.push("The owner blocked an earlier order with this email."); }'),
  before('const result3 = await createPhoneBooking(env.DATABASE_URL, {', 'if (await isBlockedClient(sql, [input2.phone])) throw new ReceptionistError("Appointment unavailable", 409);'), // input is called input2 in the bundle
  before('const decision = importDecision(job, slot, visits, linked, before.unclear.includes(job.id))', step),
  ['imported: 0, followed: 0,', 'imported: 0, refused: 0, followed: 0,'],
]
export function applyPatch(live) {
  if (/isBlockedClient|blockKey/.test(live)) throw Error('already in the live bundle')
  if (!live.includes('ReceptionistError = class extends Error')) throw Error('ReceptionistError missing or renamed')
  let out = live
  for (const [find, replace] of edits) {
    if (out.split(find).length !== 2) throw Error(`not found exactly once in the live bundle: ${find.slice(0, 60)}`)
    out = out.replace(find, () => replace)
  }
  let back = out
  for (const [find, replace] of [...edits].reverse()) back = back.replace(replace, () => find)
  if (back !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(process.argv[3], applyPatch(readFileSync(process.argv[2], 'utf8')))
