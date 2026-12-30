import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { applyPatch, buildPatch } from './claude-live-patch.mjs'

test('the Claude release patch swaps one block, touches only its own places and refuses anything unexpected', async () => {
  const real = buildPatch()
  new Function(real.block)
  const old = `${real.start}\nvar old = (() => {${real.end}`
  const patch = { ...real, length: old.length, sha256: createHash('sha256').update(old).digest('hex') }
  const live = real.edits.slice(0, 2).map(([before]) => before).join('\n//\n') + old + real.edits.slice(2).map(([before]) => before).join('\n//\n') + '\n// end\n'
  const out = await applyPatch(live, patch)
  assert.ok(out.includes('/mcp/claude') && out.endsWith('\n// end\n') && !out.includes('var old = '))
  assert.equal(out.length, live.length - old.length + real.block.length + real.edits.reduce((sum, [before, after]) => sum + after.length - before.length, 0))
  await assert.rejects(applyPatch(out, patch), /already/)
  await assert.rejects(applyPatch(live, real), /not where it was|was changed/)
  await assert.rejects(applyPatch(live.replace('var old', 'var odd'), patch), /was changed/)
  await assert.rejects(applyPatch(live.replace('Alex Appliance Repair website', 'x'), patch), /not found exactly once/)
})
