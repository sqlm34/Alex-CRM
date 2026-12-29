// Refuses bookings from numbers on the owner's block list (docs/workiz-sync.md, "Blocked clients").
// Small replacements for the live Worker bundle (base: 6fe43acb), for Find and Replace in Cloudflare's editor.
// Usage from repo root: node scripts/blocked-clients-live-patch.mjs <live-worker.js> <output.js>
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'

const read = file => readFileSync(new URL(`../worker/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
// A plain function of the bundle: the Workiz link is a closed block after it and can use it too.
const lookup = stripTypeScriptTypes(read('blockedClients.ts')).replace(/\/\*\*[\s\S]*?\*\/\n/, '').replace(/^export /m, '').trim()
const link = read('workizSync.ts')
const step = link.slice(link.indexOf('    if (live && await isBlockedClient('), link.indexOf('    const decision = importDecision('))
const slot = '    if (!slot || slot.date < today) continue\n'
const decision = '    const decision = importDecision('
const risk = 'async function calculateBookingRisk(sql, {'
const booked = '          book: async (callId, input, channel) => {\n'
const phone = '  if (phone) {\n    const phonesFromDevice = '
export const edits = [
  [risk, `${lookup}\n${risk}`],
  ['  turnstile,\n  elapsedMs\n}) {', '  turnstile,\n  elapsedMs,\n  email = ""\n}) {'],
  [phone, `  if (phone && await isBlockedClient(sql, [phone], email)) {\n    score += 80;\n    reasons.push("The owner blocked this client.");\n  }\n${phone}`],
  ['    phone,\n    address,\n    turnstile: { success: true },\n', '    phone,\n    email,\n    address,\n    turnstile: { success: true },\n'],
  [booked, `${booked}            if (await isBlockedClient(sql, [input.phone])) throw new ReceptionistError("Appointment unavailable", 409);\n`],
  [slot + decision, slot + step + decision],
  ['imported: 0, followed: 0,', 'imported: 0, refused: 0, followed: 0,'],
]
export function applyPatch(live) {
  if (/isBlockedClient|blockKey/.test(live)) throw Error('already in the live bundle')
  if (live.split('class ReceptionistError extends').length !== 2 && live.split('ReceptionistError = class').length !== 2) throw Error('ReceptionistError missing or renamed')
  let out = live
  for (const [before, after] of edits) {
    if (out.split(before).length !== 2) throw Error(`not found exactly once in the live bundle: ${before.trim().slice(0, 60)}`)
    out = out.replace(before, () => after)
  }
  let back = out
  for (const [before, after] of [...edits].reverse()) back = back.replace(after, () => before)
  if (back !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(process.argv[3], applyPatch(readFileSync(process.argv[2], 'utf8')))
