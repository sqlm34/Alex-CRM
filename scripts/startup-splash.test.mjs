import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const url = name => new URL('../' + name, import.meta.url)
const read = name => readFileSync(url(name), 'utf8')

test('CRM opens directly, without a startup splash', () => {
  assert.equal(existsSync(url('src/StartupSplash.tsx')), false)
  assert.equal(existsSync(url('src/StartupSplash.css')), false)
  for (const name of ['src/main.tsx', 'src/App.tsx', 'index.html']) {
    assert.doesNotMatch(read(name), /StartupSplash|android-startup|startup-splash/)
  }
  assert.match(read('src/main.tsx'), /<StrictMode>\s*<RootErrorBoundary>\s*<App \/>\s*<\/RootErrorBoundary>\s*<\/StrictMode>/)
})
