// The marks Ordered and Got Parts: node --test scripts/part-marks.test.mjs   (APPROVAL_WORKER=<bundle> runs it on a patched server bundle)
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createLab } from './fixtures/approval-lab.mjs'

let lab
before(async () => { lab = await createLab() })
after(async () => { await lab?.close() })
const list = async (token = lab.token) => (await lab.api('GET', 'part-marks', undefined, token)).data.marks
const set = (id, mark, on, token = lab.token) => lab.api('POST', `jobs/${id}/part-marks`, { mark, on }, token)

test('each mark is put on and taken off by itself, and the order is never touched', async () => {
  await lab.addJob('P-1')
  await lab.addJob('P-2')
  const jobs = async () => (await lab.db.query('select * from jobs order by id')).rows
  const untouched = await jobs()
  assert.deepEqual(await list(), {})
  assert.deepEqual((await set('P-1', 'ordered', true)).data, { ordered: true, got: false })
  assert.deepEqual((await set('P-1', 'got', true)).data, { ordered: true, got: true })
  assert.deepEqual(await list(), { 'P-1': { ordered: true, got: true } })
  const at = async () => (await lab.db.query("select ordered_at from job_part_marks where job_id = 'P-1'")).rows[0].ordered_at
  const first = await at()
  assert.deepEqual((await set('P-1', 'ordered', true)).data, { ordered: true, got: true })
  assert.deepEqual(await at(), first, 'a second tap keeps the first time')
  assert.deepEqual((await set('P-1', 'ordered', false)).data, { ordered: false, got: true })
  assert.deepEqual((await set('P-1', 'got', false)).data, { ordered: false, got: false })
  assert.deepEqual(await list(), {}, 'an order without marks is not listed')
  assert.deepEqual((await set('P-2', 'got', true)).data, { ordered: false, got: true })
  assert.deepEqual(await jobs(), untouched)
  assert.deepEqual(lab.blocked, [], 'nobody is messaged and no other server is asked')
})

test('wrong requests change nothing', async () => {
  await lab.addJob('P-3')
  for (const body of [{ mark: 'got' }, { mark: 'ordered_at', on: true }, { mark: 'canceled', on: true }, { on: true }, [], 'x']) assert.equal((await lab.api('POST', 'jobs/P-3/part-marks', body, lab.token)).status, 400, JSON.stringify(body))
  assert.equal((await set('P-unknown', 'got', true)).status, 404)
  assert.equal((await lab.api('GET', 'part-marks')).status, 401)
  assert.equal((await lab.api('POST', 'jobs/P-3/part-marks', { mark: 'got', on: true })).status, 401)
  assert.equal((await list())['P-3'], undefined)
})

test('a technician sees and marks only their own orders', async () => {
  await lab.addJob('P-4')
  await lab.addJob('P-5')
  await set('P-4', 'ordered', true)
  await lab.db.query("insert into approved_users (email, role) values ('tech@example.invalid', 'technician') on conflict (email) do update set role = 'technician'")
  const { data } = await lab.api('POST', 'auth/register', { email: 'tech@example.invalid', name: 'Lab Technician', password: 'invented-password-only' })
  assert.ok(data.token, JSON.stringify(data))
  await lab.db.query("update jobs set created_by_user_id = (select id from users where email = 'tech@example.invalid') where id = 'P-5'")
  assert.equal((await set('P-4', 'got', true, data.token)).status, 404)
  assert.equal((await set('P-5', 'got', true, data.token)).status, 200)
  assert.deepEqual(await list(data.token), { 'P-5': { ordered: false, got: true } })
  assert.deepEqual((await list())['P-4'], { ordered: true, got: false })
})

test('deleting an order takes its marks with it', async () => {
  await lab.addJob('P-6')
  await set('P-6', 'ordered', true)
  assert.equal((await lab.api('DELETE', 'jobs/P-6', undefined, lab.token)).status, 200)
  assert.equal((await lab.db.query("select 1 from job_part_marks where job_id = 'P-6'")).rows.length, 0)
})
