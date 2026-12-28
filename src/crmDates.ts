// Plain dates the way a person says them. Values are business dates, YYYY-MM-DD.
export const dayDate = (value: string) => new Date(`${value}T12:00:00Z`)
export const dayText = (value: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(dayDate(value))
export const addDays = (value: string, days: number) => {
  const date = dayDate(value)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
export const dayHeading = (value: string, today: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { name: value || 'No date', date: '' }
  const name = value === today ? 'Today' : value === addDays(today, 1) ? 'Tomorrow' : dayText(value, { weekday: 'long' })
  return { name, date: dayText(value, value.slice(0, 4) === today.slice(0, 4) ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }) }
}
/** "Today", "Tomorrow", "Sat, Dec 26", and the year only when it is not this one. */
export const shortDay = (value: string, today: string) => {
  const heading = dayHeading(value, today)
  return !heading.date || value === today || heading.name === 'Tomorrow' ? heading.name : `${dayText(value, { weekday: 'short' })}, ${heading.date}`
}
/** "9:00 AM - 11:00 AM; 1:00 PM - 3:00 PM" reads "9 AM to 11 AM, 1 PM to 3 PM". */
export const plainWindows = (value: string) => value.split(';').map(part => part.trim().replaceAll(':00', '').replace(' - ', ' to ')).filter(Boolean).join(', ')
