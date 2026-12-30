import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { applyAnswers, buildAnswers } from './claude-answers-live-patch.mjs'
import { buildPatch } from './mcp-live-patch.mjs'

test('the clearer answers turn the live Claude block into the one of this branch, and nothing else', () => {
  const live = JSON.parse(readFileSync(new URL('../release/claude-live-patch.json', import.meta.url), 'utf8')).block
  const out = applyAnswers(`// before\n${live}// after\n`, buildAnswers())
  assert.equal(out, `// before\n${buildPatch().block}// after\n`)
  new Function(out)
  assert.throws(() => applyAnswers(out, buildAnswers()), /not found exactly once|code changed/)
})
