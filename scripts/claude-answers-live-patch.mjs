// Clearer answers on /mcp/claude, put into the exact live Worker bundle of Dec 30, 2026 (Worker 3b281b69).
// Usage from repo root: node scripts/claude-answers-live-patch.mjs <live-worker.js> <output.js>
// Or: node scripts/claude-answers-live-patch.mjs --print > patch.json. Undo: promote 3b281b69.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildPatch as chatgpt } from './mcp-live-patch.mjs'

const same = "/** /mcp/claude: the same booking for Claude"
const website = "        return result({ ...value, website:"
const caught = "      } catch (error) { return failure(backend, name, error) }\n    })\n  return server\n}\nfunction buildServer("
const slot = "    slot_unavailable: 'This arrival window is no longer available. Call getAvailableSlots"
/** Each new text is cut out of the block that this branch builds, so the live code is the tested code. */
export function buildAnswers() {
  const { block } = chatgpt()
  const from = (start, end) => {
    const at = block.indexOf(start), to = block.indexOf(end, at)
    if (at < 0 || to < 0 || block.split(start).length !== 2) throw Error(`not found: ${start.trim().slice(0, 40)}`)
    return block.slice(at, to + end.length)
  }
  return [
    [same, from("/** The backend's next steps", same)],
    ["        if (name !== 'getBusinessInfo') return result(value)\n        const phone = await backend.contactPhone?.() || ''\n" + website, from("        if (name !== 'getBusinessInfo' &&", website)],
    [caught, from("      } catch (error) {\n        // A ZIP code outside", 'function buildServer(')],
    [slot, from('    outside_service_area:', slot)],
  ]
}
export function applyAnswers(live, edits) {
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
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') process.stdout.write(JSON.stringify(buildAnswers()))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyAnswers(live, buildAnswers())
    writeFileSync(process.argv[3], out)
    console.log('ok', live.length, out.length)
  }
}
