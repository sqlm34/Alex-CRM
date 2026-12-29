import test from 'node:test'
import assert from 'node:assert/strict'
import { applyPatch, buildPatch, name } from './mcp-live-patch.mjs'

const helpers = `
var external_exports = {};
function requireScope() {}
async function authenticate() {}
function resolveMcpConfig() {}
async function digest() {}
var McpError = class extends Error {};
function calendarDate() {}
function serviceEligibility() {}
function validateReceptionistSettings() {}
function serviceZipDecision() {}
function bookingPersistenceStatements() {}
function challenge() {}
function resource() {}
`
test('the release patch parses, touches only its own places and refuses a second run', () => {
  const patch = buildPatch()
  new Function(patch.block)
  const live = helpers + patch.edits.map(([before]) => before).join('\n// next\n') + '\n// CRM <-> Workiz link (branch feat/workiz-sync).\nvar link;\n'
  const out = applyPatch(live, patch)
  assert.ok(out.indexOf(name) < out.indexOf('// CRM <-> Workiz link'))
  assert.equal(out.length, live.length + patch.block.length + patch.edits.reduce((sum, [before, after]) => sum + after.length - before.length, 0))
  assert.throws(() => applyPatch(out, patch), /already/)
  assert.throws(() => applyPatch(live.replace('MCP maintenance failed', 'x'), patch), /not found exactly once/)
  assert.throws(() => applyPatch(live.replace('function resource(', 'function resource2('), patch), /helper missing/)
})
