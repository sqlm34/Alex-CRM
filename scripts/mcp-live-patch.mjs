// Puts this branch's ChatGPT booking into the exact live Worker bundle (live has code that is in no single branch).
// Usage from repo root: node scripts/mcp-live-patch.mjs <live-worker.js> <output.js>
// Or: node scripts/mcp-live-patch.mjs --print > patch.json, and applyPatch(live, patch) wherever the live code is open.
// Needs only Node 22.13 or newer, no installed packages.
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'

export const name = 'ChatGptBooking20261229'
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const plain = source => stripTypeScriptTypes(source).replace(/^import [^\n]*\n/gm, '').replace(/^export (?=async |function |const |class )/gm, '')
  .replace(/(\S) {2,}/g, '$1 ').replace(/[ ;]+$/gm, end => end.includes(';') ? ';' : '').replace(/\n{3,}/g, '\n\n').trim()

/** The block and the exact replacements. Everything else in the live bundle stays as it is. */
export function buildPatch() {
  const guest = read('worker/mcp/security.ts').match(/^export async function guestPrincipal[\s\S]*?^}$/m)?.[0]
  if (!guest) throw Error('guestPrincipal not found')
  const source = ['schemas', 'confirmation', 'guestConfirmation', 'messages', 'claude', 'health', 'server', 'backend']
    .map(part => `// worker/mcp/${part}.ts\n${plain(read(`worker/mcp/${part}.ts`))}`).join('\n\n')
  if (/^\s*(import|export)\b/m.test(source)) throw Error('unsupported import or export in worker/mcp')
  const block = `
// Booking through ChatGPT (branch feat/mcp-guest-booking). The older mcpRoute and createBackend above are no longer called.
var ${name} = (() => {
const z = external_exports
${plain(guest)}

${source}

return { mcpRoute, createBackend, watchMcp, selfCheckMcp, ownerMail };
})();
`
  const edits = [
    ['      return mcpRoute(request, env, (principal) => {\n', `      return ${name}.mcpRoute(request, env, (principal) => {\n`],
    ['        return createBackend({\n', `        return ${name}.createBackend({\n`],
    ['title: event === "created" ? "MCP booking confirmed" : "MCP booking canceled", body: `${job.customer} - ${job.appliance}`, event }',
      'title: event === "created" ? "ChatGPT booking" : "ChatGPT booking canceled", body: `${job.customer} - ${job.appliance}${job.job_text ? " (phone not verified)" : ""}`, event }'],
    ['ctx.waitUntil(processBookingNotifications(env).catch(() => console.error("MCP customer notification failed")));\n',
      `ctx.waitUntil(processBookingNotifications(env).catch(() => console.error("MCP customer notification failed")));
            // The guest page saves the order itself, so the Workiz link starts here and not from the address of the request.
            if (env.WORKIZ_API_KEY) ctx.waitUntil(WorkizSync20261227.safelySyncWorkiz(getSql(env), env)
              .then(() => new Promise((resolve) => setTimeout(resolve, 12e3))).then(() => WorkizSync20261227.safelySyncWorkiz(getSql(env), env)));\n`],
    [']).catch(() => console.error("MCP maintenance failed")));\n', `]).catch(() => console.error("MCP maintenance failed")));
      ctx.waitUntil(${name}.watchMcp({
        query: (text2, values) => sql.query(text2, values),
        alert: (subject, text2) => ${name}.ownerMail(env, subject, text2),
        selfCheck: async () => {
          const [row] = await sql.query("select settings from receptionist_settings where singleton=true");
          return ${name}.selfCheckMcp(resolveMcpConfig(env), (request) => index_default.fetch(request, env, ctx), row?.settings?.zipOnlyZips || row?.settings?.serviceZips || []);
        }
      }).catch((error62) => console.error("MCP watch failed:", error62?.message)));\n`],
    ['`<p><strong>New booking from Alex Appliance Repair website</strong></p>`',
      '`<p><strong>New booking from ${job.booking_source_detail === "mcp_assistant" ? "ChatGPT" : "Alex Appliance Repair website"}</strong></p>${job.booking_source_detail === "mcp_assistant" && job.job_text ? `<p>${escapeHtml2(job.job_text)}</p>` : ""}`'],
    ["      when booking_source_detail='voice_assistant' then 'Website voice'\n", "      when booking_source_detail='voice_assistant' then 'Website voice'\n      when booking_source_detail='mcp_assistant' then 'ChatGPT'\n"],
    [" || path === '/mcp' || path.endsWith('/tools/createBooking')", " || path.endsWith('/tools/createBooking')"],
    ["  if (path === '/api/public/booking/availability' || path.endsWith('/tools/checkAvailability')) return 'refresh'", "  if (path === '/api/public/booking/availability' || (method === 'POST' && path === '/mcp') || path.endsWith('/tools/checkAvailability')) return 'refresh'"],
    ['title: "AI assistant ', 'title: "ChatGPT '],
  ]
  return { name, block, edits }
}

/** Runs anywhere, the browser included. Stops unless every place is found exactly once and the rest is untouched. */
export function applyPatch(live, { name, block, edits }) {
  if (live.includes(name)) throw Error('this version is already in the live bundle')
  let out = live
  for (const [before, after] of edits) {
    if (out.split(before).length !== 2) throw Error(`not found exactly once in the live bundle: ${before.trim().slice(0, 60)}`)
    out = out.replace(before, () => after)
  }
  for (const needed of ['var external_exports = ', 'function requireScope(', 'async function authenticate(', 'function resolveMcpConfig(', 'async function digest(', 'var McpError = class', 'function calendarDate(',
    'function serviceEligibility(', 'function validateReceptionistSettings(', 'function serviceZipDecision(', 'function bookingPersistenceStatements(', 'function challenge(', 'function resource('])
    if (out.split(`\n${needed}`).length !== 2) throw Error(`helper missing, renamed or not unique in the live bundle: ${needed}`)
  // Before the past orders and the Workiz link: their own patch scripts expect to be last.
  const last = ['\n// Past orders from Workiz (branch', '\n// CRM <-> Workiz link (branch'].map(text => out.indexOf(text)).filter(at => at >= 0)
  const at = last.length ? Math.min(...last) : out.length
  out = out.slice(0, at) + block + out.slice(at)
  let back = out.replace(block, () => '')
  for (const [before, after] of [...edits].reverse()) back = back.replace(after, () => before)
  if (back !== live) throw Error('live code changed')
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') process.stdout.write(JSON.stringify(buildPatch()))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyPatch(live, buildPatch())
    writeFileSync(process.argv[3], out)
    console.log('ok, ChatGPT booking added', live.length, out.length)
  }
}
