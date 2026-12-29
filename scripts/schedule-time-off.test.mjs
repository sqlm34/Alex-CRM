import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scheduleTimelineRows, withTimeOffDates, workizTimeOffNote } from '../src/schedule-time-off.ts'
const jobs = [
  { id: '9', window: '9:00 AM - 11:00 AM' },
  { id: '1', window: '1:00 PM - 3:00 PM' },
  { id: '5', window: '5:00 PM - 7:00 PM' },
]
const block = (id, service_window, all_day = false, blocked_date = '2026-11-30') =>
  ({ id, blocked_date, service_window, all_day })
const ids = rows => rows.map(row => (row.job || row.block).id)
test('places timed blocks between the right jobs independent of input order', () => {
  const blocks = [block('3', '3:00 PM - 5:00 PM'), block('11', '11:00 AM - 1:00 PM')]
  assert.deepEqual(ids(scheduleTimelineRows({ jobs, blocks })), ['9', '11', '1', '3', '5'])
})
test('whole-day blocks stay at the top and identical job starts are stable', () => {
  const blocks = [block('later', 'not scheduled'), block('all', null, true), block('same', '1:00 PM - 3:00 PM')]
  const sameJob = { id: 'samejob', window: jobs[1].window }
  assert.deepEqual(ids(scheduleTimelineRows({ jobs: [...jobs, sameJob], blocks })), ['all', '9', 'same', '1', 'samejob', '5', 'later'])
})
test('keeps days containing just Time Off and orders AM, noon and PM correctly', () => {
  const blocks = [block('12pm', '12:00pm – 1:00pm'), block('12am', '12:00 am - 1:00 am'), block('2pm', '2:00 PM - 4:00 PM')]
  const [day] = withTimeOffDates([], blocks)
  assert.equal(day.date, '2026-11-30')
  assert.deepEqual(ids(scheduleTimelineRows(day)), ['12am', '12pm', '2pm'])
})
test('only time off written by the Workiz link is explained instead of deleted', () => {
  assert.equal(workizTimeOffNote('0b8f6c1e-7f7e-4b7a-9a53-0d7d8f1b2c3d'), '')
  assert.match(workizTimeOffNote('workiz:2027-01-01:12:00 AM - 11:59 PM'), /Remove it in Workiz/)
  assert.match(workizTimeOffNote('workiz:closed:2027-01-04:1:00 PM - 3:00 PM|x|'), /goes away by itself/)
})
