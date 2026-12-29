import type { AvailabilityBlock } from './api'

export function withTimeOffDates<T extends { date: string; jobs: unknown[] }>(groups: T[], blocks: AvailabilityBlock[]) {
  const result = new Map<string, { date: string; jobs: T['jobs']; blocks: AvailabilityBlock[] }>()
  for (const group of groups) result.set(group.date, { ...group, blocks: [] })
  for (const block of blocks) {
    const date = block.blocked_date.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const group = result.get(date) || { date, jobs: [] as unknown as T['jobs'], blocks: [] }
    group.blocks.push(block)
    result.set(date, group)
  }
  return [...result.values()].sort((a, b) => a.date.localeCompare(b.date))
}

type TimedJob = { id: string; window: string }

function timelineStart(value?: string | null) {
  const match = String(value || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i)
  if (!match) return Number.MAX_SAFE_INTEGER
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 1 || hours > 12 || minutes > 59) return Number.MAX_SAFE_INTEGER
  return (hours % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + minutes
}

export function scheduleTimelineRows<T extends TimedJob>(group: { jobs: T[]; blocks: AvailabilityBlock[] }) {
  return [
    ...group.blocks.map(block => ({ block, start: block.all_day ? -1 : timelineStart(block.service_window) } as const)),
    ...group.jobs.map(job => ({ job, start: timelineStart(job.window) } as const)),
  ].sort((a, b) => a.start - b.start)
}

/** Time the Workiz link writes itself (worker/workizSync.ts) comes back within minutes, so deleting it here would not last. */
export function workizTimeOffNote(id: string) {
  if (id.startsWith('workiz:closed:')) return 'You closed an order booked for this time. It stays taken until the visit was due to start, then it goes away by itself.'
  if (id.startsWith('workiz:')) return 'This time is taken in Workiz, so it can’t be deleted here. Remove it in Workiz and it will leave the CRM in about 5 minutes.'
  return ''
}
