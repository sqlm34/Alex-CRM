// Puts booking through Claude (branch feat/claude-connector) into the exact live Worker bundle of Dec 29, 2026 (Worker 5365ce4b).
// Usage from repo root: node scripts/claude-live-patch.mjs <live-worker.js> <output.js>
// Or: node scripts/claude-live-patch.mjs --print > patch.json, and applyPatch(live, patch) wherever the live code is open.
// Needs only Node 22.13 or newer, no installed packages.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildPatch as chatgpt } from './mcp-live-patch.mjs'

export function buildPatch() {
  return {
    block: chatgpt().block,
    // The block that mcp-live-patch.mjs put in on Dec 29 (commit 4971ece): replaced only if it is still that very text.
    start: '\n// Booking through ChatGPT (branch feat/mcp-guest-booking).', end: '\nreturn { mcpRoute, createBackend, watchMcp, selfCheckMcp, ownerMail };\n})();\n',
    length: 58467, sha256: 'c0e5dc5a0ddbfa3fef65cc413b0c8b016c7c42609a79afbc7757ce3f044883b5',
    edits: [
      ['title: event === "created" ? "ChatGPT booking" : "ChatGPT booking canceled"', 'title: `${job.booking_source_detail === "claude_assistant" ? "Claude" : "ChatGPT"} booking${event === "created" ? "" : " canceled"}`'],
      ['${job.booking_source_detail === "mcp_assistant" ? "ChatGPT" : "Alex Appliance Repair website"}</strong></p>${job.booking_source_detail === "mcp_assistant" && job.job_text',
        '${job.booking_source_detail === "claude_assistant" ? "Claude" : job.booking_source_detail === "mcp_assistant" ? "ChatGPT" : "Alex Appliance Repair website"}</strong></p>${["mcp_assistant", "claude_assistant"].includes(job.booking_source_detail || "") && job.job_text'],
      ["      when booking_source_detail='mcp_assistant' then 'ChatGPT'\n", "      when booking_source_detail='mcp_assistant' then 'ChatGPT'\n      when booking_source_detail='claude_assistant' then 'Claude'\n"],
      ["(method === 'POST' && path === '/mcp')", "(method === 'POST' && (path === '/mcp' || path === '/mcp/claude'))"],
      ['if (detail === "mcp_assistant") return {', 'if (detail === "claude_assistant") return { title: "Claude \\xB7 New booking", icon: "ic_stat_site_booking" };\n  if (detail === "mcp_assistant") return {'],
    ],
  }
}
/** Runs anywhere, the browser included. Stops unless every place is found exactly once and the rest is untouched. */
export async function applyPatch(live, { block, start, end, length, sha256, edits }) {
  if (live.includes('/mcp/claude')) throw Error('already in the live bundle')
  const from = live.indexOf(start), old = live.slice(from, from + length)
  if (from < 0 || live.split(start).length !== 2 || !old.endsWith(end)) throw Error('the ChatGPT block is not where it was')
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(old)))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  if (hash !== sha256) throw Error('the ChatGPT block was changed since Dec 29')
  const place = '\n//@claude-block@\n'
  let out = live.slice(0, from) + place + live.slice(from + length)
  for (const [before, after] of edits) {
    if (out.split(before).length !== 2) throw Error(`not found exactly once in the live bundle: ${before.trim().slice(0, 60)}`)
    out = out.replace(before, () => after)
  }
  out = out.replace(place, () => block)
  let back = out.replace(block, () => old)
  for (const [before, after] of [...edits].reverse()) back = back.replace(after, () => before)
  if (back !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') process.stdout.write(JSON.stringify(buildPatch()))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = await applyPatch(live, buildPatch())
    writeFileSync(process.argv[3], out)
    console.log('ok, Claude booking added', live.length, out.length)
  }
}
