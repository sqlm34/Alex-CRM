// Offline preparation only. Never calls Retell, the CRM or a booking endpoint.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { withPhoneReliability } from '../worker/receptionist/phone-reliability.ts'

const [input, output] = process.argv.slice(2)
if (!input || !output || resolve(input) === resolve(output)) {
  throw new Error('Usage: node scripts/prepare-emily-reliability.mjs CURRENT_PUBLISHED_PROMPT.txt CANDIDATE_PROMPT.txt (different files)')
}
writeFileSync(output, withPhoneReliability(readFileSync(input, 'utf8')), { flag: 'wx' })
console.log('Prepared candidate only. No provider or CRM changes were made.')
